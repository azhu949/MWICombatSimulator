<template>
  <section class="space-y-4" :class="{ 'advisor-cow': isIroncowGameMode }">
    <template v-if="isIroncowGameMode">
      <header class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0 flex-1 basis-80">
          <h2 class="flex items-center gap-2 font-heading text-xl font-semibold">
            <Sparkles class="size-5 text-primary" aria-hidden="true" />{{ t('common:menu.advisor') }}
          </h2>
          <p class="mt-1 text-xs leading-5 text-muted-foreground">{{ a('ironPurpose') }}</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button v-if="advisorHasResults && !scanBusy" type="button" class="button-secondary" @click="showIronResults">
            {{ t('common:ironcowOptimizer.viewResults') }}
          </button>
          <button v-if="isRunning" type="button" class="button-danger" @click="simulator.stopAdvisorScan()">
            <Square class="size-4" aria-hidden="true" />{{ a('stop') }}
          </button>
          <button v-else type="button" class="button-primary" :disabled="scanBusy || !!scanBlock" @click="runAdvisor()">
            <Play class="size-4" aria-hidden="true" />{{ a(scanBusy ? 'running' : 'run') }}
          </button>
        </div>
      </header>
      <div
        v-if="scanBusy || runtime.phase === 'cancelled' || (advisorHasResults && runtime.lastRunAt)"
        role="status"
        class="flex flex-wrap items-center gap-3 text-xs text-muted-foreground"
      >
        {{ scanBusy && !isRunning ? a('running') : runtimeStatusText }}
        <progress
          v-if="isRunning"
          class="h-2 min-w-24 flex-1 accent-primary"
          :value="runtime.progress"
          max="1"
          :aria-label="a('progress')"
        />
      </div>
      <p v-if="advisorErrorText" role="alert" class="text-destructive">{{ advisorErrorText }}</p>
      <fieldset class="surface-panel min-w-0" :disabled="scanBusy">
        <IroncowAdvisorTargets
          v-model:query="dropItemSearchQuery"
          :draft="filterDraft"
          :total="dropItemEntries.length"
          :entries="filteredDropItemEntries"
          :selected="selectedDropItemEntries"
          :busy="scanBusy"
          :icon-visible="dropItemIconVisible"
          @select="setDropItemSelected"
          @weight="onDropItemWeightChange"
          @clear="clearSelectedDropItems"
          @remove="removeSelectedDropItem"
        />
        <p
          v-if="scanBlock && ironcowWeightSumValid"
          role="status"
          class="mt-2 text-xs leading-5"
          :class="scanBlock === 'errorNoDropItems' ? 'text-muted-foreground' : 'text-destructive'"
        >
          {{ a(scanBlock) }}
        </p>
        <details class="iron-settings mt-4 border-t border-border">
          <summary class="flex cursor-pointer flex-wrap items-center gap-x-3 gap-y-1 pt-3">
            <Settings2 class="size-4 text-muted-foreground" aria-hidden="true" />
            <strong>{{ a('ironSettings') }}</strong>
            <span class="min-w-0 flex-1 basis-48 text-xs text-muted-foreground">
              {{ a('quickRounds') }} × {{ filterDraft.quickRounds }}
              <template v-if="filterDraft.refineTopEnabled">
                ·
                {{
                  a('refineSummary', { count: filterDraft.refineTopCount, rounds: filterDraft.refineRounds })
                }}</template
              >
              <span v-if="!ironcowWeightSumValid" role="alert" class="block text-destructive">{{
                a('weightSumError')
              }}</span>
            </span>
            <ChevronDown class="size-4 text-muted-foreground" aria-hidden="true" />
          </summary>
          <div class="iron-settings-grid">
            <label class="flex min-h-9 items-center gap-2">
              <input v-model="filterDraft.refineTopEnabled" type="checkbox" class="accent-primary" />{{
                a('enableRefine')
              }}
            </label>
            <div v-for="field in scanFields" :key="field.key">
              <label :for="'iron-' + field.key" class="control-label">{{ a(field.label) }}</label>
              <NumberField
                :id="'iron-' + field.key"
                v-model="filterDraft[field.key]"
                :min="1"
                :max="field.max"
                :disabled="isRunning"
              />
            </div>
          </div>
          <div class="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1">
            <strong>{{ a('scoreWeights') }}</strong>
            <span class="text-xs tabular-nums" :class="!ironcowWeightSumValid && 'text-destructive'">
              {{ a('weightSumLabel') }} {{ ironcowWeightSumText }} / 1
            </span>
            <button
              v-if="!ironcowWeightSumValid"
              type="button"
              class="text-xs font-medium text-primary hover:underline"
              @click="syncIroncowWeightDraft(simulator.advisor.ironcowWeights)"
            >
              {{ a('restoreWeights') }}
            </button>
          </div>
          <div class="iron-settings-grid">
            <label v-for="field in ironcowInputFields" :key="field.key">
              <span class="control-label">{{ field.label }}</span>
              <input
                type="number"
                class="control-input"
                min="0"
                step="any"
                :value="ironcowWeightDraft[field.key]"
                :aria-invalid="!ironcowWeightSumValid || undefined"
                @input="onIroncowWeightInput(field.key, $event)"
                @change="onIroncowWeightChange"
              />
            </label>
          </div>
          <p v-if="!ironcowWeightSumValid" class="mt-2 text-xs">{{ customWeightSummaryText }}</p>
          <details class="mt-3 text-xs leading-5 text-muted-foreground">
            <summary class="cursor-pointer py-1 font-medium text-foreground">{{ a('scoreExplainTitle') }}</summary>
            <p
              v-for="key in ['scoreExplainIroncow1', 'scoreExplainIroncow2', 'ironConfidence']"
              :key="key"
              class="mt-1"
            >
              {{ a(key) }}
            </p>
          </details>
        </details>
      </fieldset>
      <div class="flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-muted-foreground">
        <span>{{ selectedPlayersLabel }}</span>
        <span v-if="simulator.selectedPlayers.length"
          >{{ a('metricPlayer') }} · {{ simulator.resolvedAdvisorMetricPlayer.name }}</span
        >
        <strong v-if="selectedDropItemHrids.length" class="text-foreground">{{
          a('scanTargets', { count: ironCandidates })
        }}</strong>
      </div>
    </template>
    <div v-else class="grid grid-cols-1 gap-4">
      <div class="surface-panel overflow-hidden">
        <div class="flex flex-col gap-4 lg:flex-row lg:items-start">
          <div class="space-y-2">
            <p class="text-xs uppercase text-primary">{{ t('common:advisor.eyebrow', 'Advisor') }}</p>
            <h2 class="font-heading text-2xl font-semibold text-foreground">
              {{ t('common:advisor.title', 'Farm Advisor') }}
            </h2>
            <p class="max-w-3xl text-sm leading-6 text-foreground/85">
              {{
                t(
                  'common:advisor.desc',
                  'Use your current team, buffs, achievements, housing, pricing, and run duration to rank the best farming targets across solo zones and group zones.',
                )
              }}
            </p>
            <DisclosurePanel
              :title="t('common:advisor.scoreExplainTitle', 'How the Composite Score and Confidence are computed')"
              class="max-w-3xl"
            >
              <div class="space-y-3 text-xs leading-6 text-foreground/85">
                <div>
                  <p class="font-semibold text-foreground">
                    {{ t('common:advisor.scoreExplainCompositeHeading', 'How is the composite score computed?') }}
                  </p>
                  <ul class="mt-1 list-disc space-y-1 pl-5">
                    <li>
                      {{
                        t(
                          'common:advisor.scoreExplainComposite1',
                          'Each target is rated on 3 metrics: Daily Profit, XP/h, and Safety (derived from Deaths/h). Kills/h is shown for reference only and does not affect the composite score.',
                        )
                      }}
                    </li>
                    <li>
                      {{
                        t(
                          'common:advisor.scoreExplainComposite2',
                          'Each metric is compared against all candidates to produce a 0–100 relative score.',
                        )
                      }}
                    </li>
                    <li>
                      {{
                        t(
                          'common:advisor.scoreExplainComposite3',
                          'Scores are weighted by your chosen goal preset (Balanced / Profit / XP / Safe / Custom) into a base score.',
                        )
                      }}
                    </li>
                    <li>
                      {{
                        t(
                          'common:advisor.scoreExplainComposite4',
                          'Final score = base score × (0.85 + 0.15 × confidence).',
                        )
                      }}
                    </li>
                  </ul>
                </div>
                <div>
                  <p class="font-semibold text-foreground">
                    {{ t('common:advisor.scoreExplainConfidenceHeading', 'How is confidence computed?') }}
                  </p>
                  <ul class="mt-1 list-disc space-y-1 pl-5">
                    <li>
                      {{
                        t(
                          'common:advisor.scoreExplainConfidence1',
                          'Reflects how consistent results are across multiple scans — the closer the per-run data, the higher confidence.',
                        )
                      }}
                    </li>
                    <li>
                      {{
                        t(
                          'common:advisor.scoreExplainConfidence2',
                          'Sample size: more rounds → higher confidence (10–20 refine rounds approaches the ceiling).',
                        )
                      }}
                    </li>
                    <li>
                      {{
                        t(
                          'common:advisor.scoreExplainConfidence3',
                          'Run-to-run variance: the smaller the variance in profit / XP / deaths across rounds, the higher confidence.',
                        )
                      }}
                    </li>
                    <li>
                      {{
                        t(
                          'common:advisor.scoreExplainConfidence4',
                          'The penalty for low confidence is small (~15%); even at 0% confidence the final score still preserves 85% of the base score.',
                        )
                      }}
                    </li>
                  </ul>
                </div>
                <div>
                  <p class="font-semibold text-foreground">
                    {{ t('common:advisor.presetIroncow', 'Iron Cow') }}
                  </p>
                  <ul class="mt-1 list-disc space-y-1 pl-5">
                    <li>
                      {{
                        t(
                          'common:advisor.scoreExplainIroncow1',
                          'Iron Cow mode cannot use the player market, so the goal is item throughput per hour of your own time: weighted drops divided by combat time plus the production time of the food and drinks consumed (recursively down to raw materials). Loot-only ingredients count as 0 production time because they already come from combat.',
                        )
                      }}
                    </li>
                    <li>
                      {{
                        t(
                          'common:advisor.scoreExplainIroncow2',
                          'Four weights (efficiency / quantity / safety / XP) must sum to 1, otherwise they are not applied. Per-item weights only rescale the weighted drops of that item.',
                        )
                      }}
                    </li>
                  </ul>
                </div>
              </div>
            </DisclosurePanel>
            <div class="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span class="rounded-md border border-border bg-muted/40 px-2.5 py-1">{{ selectedPlayersLabel }}</span>
              <span class="rounded-md border border-border bg-muted/40 px-2.5 py-1">{{ metricPlayerLabel }}</span>
              <span class="rounded-md border border-border bg-muted/40 px-2.5 py-1">{{ runtimeStatusText }}</span>
              <span v-if="!isIroncowGameMode" class="rounded-md border border-border bg-muted/40 px-2.5 py-1">{{
                pricingModeText
              }}</span>
            </div>
          </div>
        </div>

        <div class="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <div class="space-y-3 rounded-md border border-border bg-muted/40 p-4">
            <div class="flex flex-wrap items-center gap-2">
              <span class="control-label mb-0">{{ t('common:advisor.goal', 'Goal') }}</span>
              <button
                v-for="preset in presetOptions"
                :key="preset.value"
                type="button"
                :class="[
                  'rounded-md border px-3 py-1.5 text-xs transition',
                  simulator.advisor.goalPreset === preset.value
                    ? 'border-primary/40 bg-primary/10 text-primary'
                    : 'border-border bg-muted/40 text-foreground/85 hover:border-primary/40 hover:text-primary',
                  isRunning ? 'cursor-not-allowed opacity-60' : '',
                ]"
                :disabled="isRunning"
                @click="setPreset(preset.value)"
              >
                {{ preset.label }}
              </button>
            </div>

            <div v-if="isIroncowGoal" class="grid gap-3 sm:grid-cols-2 xl:grid-cols-2">
              <label v-for="weight in ironcowInputFields" :key="weight.key" class="block">
                <span class="control-label">{{ weight.label }}</span>
                <input
                  :value="ironcowWeightDraft[weight.key] ?? 0"
                  type="number"
                  min="0"
                  step="0.01"
                  class="control-input"
                  :disabled="isRunning"
                  @input="(event) => onIroncowWeightInput(weight.key, event)"
                  @change="onIroncowWeightChange"
                />
              </label>
            </div>
            <div v-else class="grid gap-3 sm:grid-cols-2 xl:grid-cols-2">
              <label v-for="weight in customInputFields" :key="weight.key" class="block">
                <span class="control-label">{{ weight.label }}</span>
                <input
                  :value="weightInputValue(weight.key)"
                  type="number"
                  min="0"
                  step="0.01"
                  class="control-input"
                  :disabled="isRunning || !isCustomGoal"
                  @input="(event) => onCustomWeightInput(weight.key, event)"
                  @change="onCustomWeightChange"
                />
              </label>
            </div>
            <template v-if="isIroncowGoal">
              <p class="text-xs text-muted-foreground">
                {{ t('common:advisor.weightSumLabel', 'Weight sum') }}: {{ ironcowWeightSumText }}
              </p>
              <p v-if="!ironcowWeightSumValid" class="text-xs font-medium text-destructive" role="alert">
                {{ t('common:advisor.weightSumError', 'The four weights must sum to 1') }}
              </p>
              <!-- 摘要恒显上次已应用的合法权重（非法输入不应用时与草稿行不一致，即“沿用上次合法权重”的直观提示）。 -->
              <p class="text-xs text-muted-foreground">
                {{ customWeightSummaryText }}
              </p>
            </template>
            <p v-else class="text-xs text-muted-foreground">
              {{ customWeightSummaryText }}
            </p>
          </div>

          <div class="space-y-3 rounded-md border border-border bg-muted/40 p-4">
            <div class="grid gap-3 sm:grid-cols-2">
              <label
                class="flex items-center gap-2 rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground"
              >
                <input
                  v-model="filterDraft.includeSoloZones"
                  type="checkbox"
                  class="accent-primary"
                  :disabled="isRunning"
                />
                <span>{{ t('common:advisor.includeSolo', 'Solo zones') }}</span>
              </label>
              <label
                class="flex items-center gap-2 rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground"
              >
                <input
                  v-model="filterDraft.includeGroupZones"
                  type="checkbox"
                  class="accent-primary"
                  :disabled="isRunning"
                />
                <span>{{ t('common:advisor.includeGroup', 'Group zones') }}</span>
              </label>
              <label
                class="flex items-center gap-2 rounded-md border border-border bg-muted/50 px-3 py-2 text-sm text-foreground"
              >
                <input
                  v-model="filterDraft.refineTopEnabled"
                  type="checkbox"
                  class="accent-primary"
                  :disabled="isRunning"
                />
                <span>{{ t('common:advisor.refineTop', 'Refine Top 8') }}</span>
              </label>
            </div>

            <div class="grid gap-3 sm:grid-cols-2">
              <div>
                <label for="advisor-refine-count" class="control-label">{{
                  t('common:advisor.refineCount', 'Refine Count')
                }}</label>
                <NumberField
                  id="advisor-refine-count"
                  v-model="filterDraft.refineTopCount"
                  :min="1"
                  :max="32"
                  :disabled="isRunning"
                />
              </div>
              <div>
                <label for="advisor-refine-rounds" class="control-label">{{
                  t('common:advisor.refineRounds', 'Refine Rounds')
                }}</label>
                <NumberField
                  id="advisor-refine-rounds"
                  v-model="filterDraft.refineRounds"
                  :min="1"
                  :max="30"
                  :disabled="isRunning"
                />
              </div>
              <div>
                <label for="advisor-quick-rounds" class="control-label">{{
                  t('common:advisor.quickRounds', 'Quick Rounds')
                }}</label>
                <NumberField
                  id="advisor-quick-rounds"
                  v-model="filterDraft.quickRounds"
                  :min="1"
                  :max="10"
                  :disabled="isRunning"
                />
              </div>
            </div>
          </div>

          <!-- 铁牛模式：目标掉落物品独立全宽面板（主角配置，不与扫描设置混排）。 -->
          <div
            v-if="isIroncowGoal"
            class="rounded-md border border-border bg-muted/40 p-4 lg:col-span-2"
            data-advisor-drop-items
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <span class="control-label mb-0">{{ t('common:advisor.dropItemsTitle', 'Target drop items') }}</span>
                <span
                  class="inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs transition"
                  :class="
                    selectedDropItemHrids.length > 0
                      ? 'border-primary/40 bg-primary/10 text-primary'
                      : 'border-border bg-muted/50 text-muted-foreground'
                  "
                >
                  {{
                    t('common:advisor.dropItemsSelectedCount', 'Selected {selected} / {total} in scope', {
                      selected: selectedDropItemHrids.length,
                      total: dropItemEntries.length,
                    })
                  }}
                </span>
              </div>
              <button
                v-if="selectedDropItemEntries.length > 0"
                type="button"
                class="rounded-md border border-border px-2.5 py-1 text-xs text-muted-foreground transition hover:border-destructive/50 hover:text-destructive disabled:cursor-not-allowed disabled:opacity-50"
                :disabled="isRunning"
                data-advisor-drop-item-clear
                @click="clearSelectedDropItems"
              >
                {{ t('common:advisor.dropItemsClear', 'Clear') }}
              </button>
            </div>
            <div class="relative mt-3">
              <Search
                class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                v-model="dropItemSearchQuery"
                type="text"
                class="control-input pl-9"
                :placeholder="t('common:advisor.dropItemsSearchPlaceholder', 'Search item name or HRID')"
                data-advisor-drop-item-search
              />
            </div>
            <!-- 已选物品 chips：名称/图标点击移除（X 图标作删除暗示），右侧数字框为该物品
                 在「加权产出」里的权重（默认 1，越大越优先）。 -->
            <div v-if="selectedDropItemEntries.length > 0" class="mt-3 flex flex-wrap items-center gap-1.5">
              <span
                v-for="entry in selectedDropItemEntries"
                :key="entry.itemHrid"
                class="inline-flex max-w-72 items-center gap-1 rounded-full border border-primary/30 bg-primary/10 pl-2.5 pr-1 py-0.5 text-xs text-primary"
                :class="entry.outOfRange ? 'border-border bg-muted/50 text-muted-foreground' : ''"
              >
                <button
                  type="button"
                  class="group inline-flex min-w-0 items-center gap-1.5 py-0.5 transition hover:text-destructive disabled:cursor-not-allowed"
                  :class="isRunning ? 'pointer-events-none cursor-not-allowed opacity-60' : ''"
                  :disabled="isRunning"
                  :title="
                    entry.outOfRange
                      ? t('common:advisor.dropItemOutOfRange', 'This item is outside the current scan scope')
                      : t('common:advisor.dropItemsClear', 'Clear')
                  "
                  :data-advisor-drop-item-out-of-range="entry.outOfRange ? 'true' : undefined"
                  @click="removeSelectedDropItem(entry.itemHrid)"
                >
                  <svg
                    v-if="dropItemIconVisible(entry.itemHrid)"
                    class="h-3.5 w-3.5 shrink-0"
                    viewBox="0 0 50 50"
                    aria-hidden="true"
                  >
                    <use :href="itemIconHref(entry.itemHrid)"></use>
                  </svg>
                  <span class="truncate">{{ entry.name }}</span>
                  <X class="h-3 w-3 shrink-0 opacity-60 transition group-hover:opacity-100" aria-hidden="true" />
                </button>
                <input
                  type="number"
                  min="0.1"
                  max="1000"
                  step="0.1"
                  class="w-14 shrink-0 rounded-full border border-primary/30 bg-background/70 px-1.5 py-0.5 text-center text-[11px] text-foreground outline-none focus:border-ring focus:ring-2 focus:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60"
                  :value="dropItemWeightValue(entry.itemHrid)"
                  :disabled="isRunning || runtime?.scanInFlight"
                  :aria-label="t('common:advisor.dropItemWeight', 'Item weight')"
                  data-advisor-drop-item-weight
                  @click.stop
                  @change="(event) => onDropItemWeightChange(entry.itemHrid, event)"
                />
              </span>
            </div>
            <!-- 候选物品：自适应多列卡片网格，选中行整卡高亮（checkbox 视觉隐藏但保留键盘可达）。 -->
            <div
              class="mt-3 grid max-h-72 grid-cols-1 gap-1.5 overflow-y-auto rounded-md border border-border bg-background/40 p-1.5 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4"
              role="list"
            >
              <label
                v-for="entry in filteredDropItemEntries"
                :key="entry.itemHrid"
                class="flex relative min-h-9 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-sm transition focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40"
                :class="[
                  isDropItemSelected(entry.itemHrid)
                    ? 'border-primary/50 bg-primary/10 text-primary'
                    : 'border-border/70 bg-background/60 text-foreground hover:border-primary/40 hover:bg-muted/50',
                  isRunning ? 'pointer-events-none cursor-not-allowed opacity-60' : '',
                ]"
                role="listitem"
              >
                <input
                  type="checkbox"
                  class="sr-only"
                  :checked="isDropItemSelected(entry.itemHrid)"
                  :disabled="isRunning"
                  @change="(event) => setDropItemSelected(entry.itemHrid, event.target.checked, event)"
                />
                <span class="flex h-5 w-5 shrink-0 items-center justify-center" aria-hidden="true">
                  <svg v-if="dropItemIconVisible(entry.itemHrid)" class="h-5 w-5" viewBox="0 0 50 50">
                    <use :href="itemIconHref(entry.itemHrid)"></use>
                  </svg>
                </span>
                <span class="min-w-0 flex-1 truncate" :title="entry.name">{{ entry.name }}</span>
                <Check v-if="isDropItemSelected(entry.itemHrid)" class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </label>
              <p
                v-if="filteredDropItemEntries.length === 0"
                class="col-span-full px-3 py-6 text-center text-sm text-muted-foreground"
              >
                {{ t('common:advisor.dropItemsEmpty', 'No matching items.') }}
              </p>
            </div>
          </div>
        </div>

        <div v-if="applyStatus || simulator.advisor.error" class="mt-4 space-y-2">
          <p
            v-if="applyStatus"
            class="rounded-md border border-success/40 bg-success/10 px-3 py-2 text-sm text-success"
          >
            {{ applyStatus }}
          </p>
          <p
            v-if="simulator.advisor.error"
            class="rounded-md border border-primary/40 bg-primary/10 px-3 py-2 text-sm text-primary"
          >
            {{ advisorErrorText }}
          </p>
        </div>
      </div>

      <aside class="surface-panel">
        <div v-if="topCardsWithRows.length === 0">
          <p class="text-sm text-muted-foreground">
            {{ t('common:advisor.noCards', 'Run the advisor to generate quick picks and top cards.') }}
          </p>
        </div>

        <div v-else class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <article
            v-for="card in topCardsWithRows"
            :key="card.key"
            class="rounded-md border border-border bg-primary/10 p-4 shadow-lg"
          >
            <div class="flex items-start justify-between gap-3">
              <div>
                <p class="text-[11px] uppercase text-primary">{{ card.title }}</p>
                <h3 class="mt-1 font-heading text-lg text-foreground">{{ getTargetLabel(card.row || card) }}</h3>
                <p class="mt-1 text-xs text-muted-foreground">
                  {{ getContentTypeLabel(card.row || card) }} · {{ getDifficultyLabel(card.row || card) }}
                </p>
              </div>
              <span class="rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs text-primary">
                {{ formatMetric(card.row?.finalScore ?? card.score, 1) }}
              </span>
            </div>
            <div v-if="card.row" class="mt-3 grid grid-cols-2 gap-2 text-xs text-foreground/85">
              <div class="rounded-md border border-border bg-muted/40 px-3 py-2">
                <p class="text-muted-foreground">
                  {{
                    isIroncowGoal
                      ? t('common:advisor.efficiencyPerHour', 'Efficiency')
                      : t('common:advisor.dailyProfit', 'Daily Profit')
                  }}
                </p>
                <p class="mt-1 text-sm text-foreground">
                  {{
                    isIroncowGoal
                      ? formatDropRate(card.row.efficiencyPerHour)
                      : formatAdvisorDailyProfitValue(card.row.profitPerHour)
                  }}
                </p>
              </div>
              <div class="rounded-md border border-border bg-muted/40 px-3 py-2">
                <p class="text-muted-foreground">
                  {{
                    isIroncowGoal
                      ? t('common:advisor.weightedDropsPerHour', 'Weighted Drops/h')
                      : t('common:advisor.xpPerHour', 'XP/h')
                  }}
                </p>
                <p class="mt-1 text-sm text-foreground">
                  {{
                    isIroncowGoal
                      ? formatDropRate(card.row.weightedDropsPerHour)
                      : formatAdvisorCompactValue(card.row.xpPerHour)
                  }}
                </p>
              </div>
            </div>
            <button
              v-if="card.row && !isIroncowGameMode"
              type="button"
              class="button-secondary mt-3 w-full justify-center"
              @click="applyToHome(card.row)"
            >
              {{ t('common:advisor.applyToHome', 'Apply to Home') }}
            </button>
          </article>
        </div>
      </aside>
    </div>

    <template v-if="isIroncowGameMode">
      <div
        v-if="advisorHasResults"
        ref="ironResults"
        tabindex="-1"
        role="region"
        :aria-label="a('tableTitle')"
        class="scroll-mt-20"
      >
        <IroncowAdvisorReport
          :rows="sortedRows"
          :picks="topCardsWithRows"
          :sort="sortState"
          :maxima="maxAdvisorRowMetrics"
          :summary="tableSummaryText"
          :metric-player="metricPlayerLabel"
          :stale="simulator.advisor.dropDataStale"
          :format="ironFormat"
          @sort="toggleAdvisorSort"
        />
      </div>
    </template>
    <div v-else-if="displayRows.length === 0" class="surface-panel">
      <p class="text-sm text-muted-foreground">
        {{
          t('common:advisor.noResults', "No advisor results yet. Click 'Run Advisor' to scan current farming targets.")
        }}
      </p>
    </div>

    <div v-else class="surface-panel overflow-x-auto">
      <p
        v-if="simulator.advisor.dropDataStale"
        class="mb-3 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-warning"
        data-advisor-drop-data-stale
      >
        {{
          t(
            'common:advisor.dropDataStale',
            'Target drop items or the goal preset changed; current results are based on stale data. Re-scan to refresh.',
          )
        }}
      </p>
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="font-heading text-base font-semibold text-primary">
            {{ t('common:advisor.tableTitle', 'Recommended Targets') }}
          </h3>
          <p class="text-xs text-muted-foreground">{{ tableSummaryText }}</p>
        </div>
        <span class="rounded-md border border-border bg-muted/40 px-3 py-1 text-xs text-foreground/85">
          {{ t('common:advisor.rowCount', 'Rows') }}: {{ displayRows.length }}
        </span>
      </div>

      <Table class="min-w-[1280px] w-full text-sm">
        <TableHeader>
          <TableRow class="border-b border-border text-left text-xs uppercase text-muted-foreground">
            <TableHead class="cursor-pointer select-none px-2 py-3" @click="toggleAdvisorSort('rank')">
              #<span class="ml-0.5">{{ advisorSortIndicator('rank') }}</span>
            </TableHead>
            <TableHead class="cursor-pointer select-none px-2 py-3" @click="toggleAdvisorSort('type')">
              {{ t('common:advisor.contentType', 'Type')
              }}<span class="ml-0.5">{{ advisorSortIndicator('type') }}</span>
            </TableHead>
            <TableHead class="cursor-pointer select-none px-2 py-3" @click="toggleAdvisorSort('target')">
              {{ t('common:advisor.target', 'Target') }}<span class="ml-0.5">{{ advisorSortIndicator('target') }}</span>
            </TableHead>
            <TableHead class="cursor-pointer select-none px-2 py-3" @click="toggleAdvisorSort('difficulty')">
              {{ t('common:advisor.difficulty', 'Difficulty')
              }}<span class="ml-0.5">{{ advisorSortIndicator('difficulty') }}</span>
            </TableHead>
            <!-- 铁牛模式不使用玩家市场：每日收益（金币口径）列整列隐藏（表头与单元格两处条件必须一致）。 -->
            <TableHead
              v-if="!isIroncowGameMode"
              class="cursor-pointer select-none px-2 py-3"
              @click="toggleAdvisorSort('profitPerHour')"
            >
              {{ t('common:advisor.dailyProfit', 'Daily Profit')
              }}<span class="ml-0.5">{{ advisorSortIndicator('profitPerHour') }}</span>
            </TableHead>
            <TableHead
              v-if="isIroncowGoal"
              class="cursor-pointer select-none px-2 py-3"
              :title="
                t(
                  'common:advisor.efficiencyColumnHint',
                  'Weighted drops per hour of combat plus the time needed to produce the food and drinks consumed',
                )
              "
              @click="toggleAdvisorSort('efficiencyPerHour')"
            >
              {{ t('common:advisor.efficiencyPerHour', 'Efficiency')
              }}<span class="ml-0.5">{{ advisorSortIndicator('efficiencyPerHour') }}</span>
            </TableHead>
            <TableHead
              v-if="isIroncowGoal"
              class="cursor-pointer select-none px-2 py-3"
              @click="toggleAdvisorSort('weightedDropsPerHour')"
            >
              {{ t('common:advisor.weightedDropsPerHour', 'Weighted Drops/h')
              }}<span class="ml-0.5">{{ advisorSortIndicator('weightedDropsPerHour') }}</span>
            </TableHead>
            <TableHead v-if="isIroncowGoal" class="px-2 py-3">
              {{ t('common:advisor.dropItemsColumn', 'Drop Items') }}
            </TableHead>
            <TableHead class="cursor-pointer select-none px-2 py-3" @click="toggleAdvisorSort('xpPerHour')">
              {{ t('common:advisor.xpPerHour', 'XP/h')
              }}<span class="ml-0.5">{{ advisorSortIndicator('xpPerHour') }}</span>
            </TableHead>
            <TableHead class="cursor-pointer select-none px-2 py-3" @click="toggleAdvisorSort('killsPerHour')">
              {{ t('common:advisor.killsPerHour', 'Kills/h')
              }}<span class="ml-0.5">{{ advisorSortIndicator('killsPerHour') }}</span>
            </TableHead>
            <TableHead class="cursor-pointer select-none px-2 py-3" @click="toggleAdvisorSort('deathsPerHour')">
              {{ t('common:advisor.deathsPerHour', 'Deaths/h')
              }}<span class="ml-0.5">{{ advisorSortIndicator('deathsPerHour') }}</span>
            </TableHead>
            <TableHead class="cursor-pointer select-none px-2 py-3" @click="toggleAdvisorSort('finalScore')">
              {{ t('common:advisor.score', 'Score')
              }}<span class="ml-0.5">{{ advisorSortIndicator('finalScore') }}</span>
            </TableHead>
            <TableHead class="px-2 py-3">{{ t('common:advisor.reason', 'Reasons') }}</TableHead>
            <TableHead class="px-2 py-3"></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow
            v-for="row in sortedRows"
            :key="row.id"
            :class="[
              'border-b border-border align-top transition-colors',
              row.rank <= 3 ? 'bg-primary/10' : 'hover:bg-muted/40',
            ]"
          >
            <TableCell class="px-2 py-3 font-medium text-foreground">{{ row.rank }}</TableCell>
            <TableCell class="px-2 py-3 text-foreground/85">{{ getContentTypeLabel(row) }}</TableCell>
            <TableCell class="px-2 py-3">
              <div class="font-medium text-foreground">{{ getTargetLabel(row) }}</div>
            </TableCell>
            <TableCell class="px-2 py-3 text-foreground/85">{{ getDifficultyLabel(row) }}</TableCell>
            <TableCell v-if="!isIroncowGameMode" class="px-2 py-3 text-foreground">
              <span
                :class="
                  Number(row.profitPerHour) === maxAdvisorRowMetrics.profitPerHour
                    ? maxMetricValueClass
                    : metricValueClass
                "
              >
                {{ formatAdvisorDailyProfitValue(row.profitPerHour) }}
              </span>
            </TableCell>
            <TableCell v-if="isIroncowGoal" class="px-2 py-3 text-foreground">
              <span
                :class="
                  Number(row.efficiencyPerHour) === maxAdvisorRowMetrics.efficiencyPerHour
                    ? maxMetricValueClass
                    : metricValueClass
                "
                :title="getEfficiencyCellTitle(row)"
              >
                {{ formatDropRate(row.efficiencyPerHour) }}
              </span>
              <p class="mt-1 text-[11px] text-muted-foreground" :title="getEfficiencyCellTitle(row)">
                {{ formatProductionHours(row) }}
              </p>
            </TableCell>
            <TableCell v-if="isIroncowGoal" class="px-2 py-3 text-foreground">
              <span
                :class="
                  Number(row.weightedDropsPerHour) === maxAdvisorRowMetrics.weightedDropsPerHour
                    ? maxMetricValueClass
                    : metricValueClass
                "
                :title="getDropsCellTitle(row)"
              >
                {{ formatDropRate(row.weightedDropsPerHour) }}
              </span>
            </TableCell>
            <TableCell v-if="isIroncowGoal" class="px-2 py-3">
              <div
                v-if="getDroppingItems(row).length > 0"
                class="flex max-w-[260px] flex-wrap gap-1.5"
                data-advisor-dropping-items
              >
                <span
                  v-for="entry in getDroppingItems(row)"
                  :key="entry.itemHrid"
                  class="inline-flex items-center gap-1 rounded-md border border-border bg-muted/40 px-1.5 py-1 text-[11px] text-foreground"
                  :title="getDroppingItemTitle(entry)"
                >
                  <svg
                    v-if="dropItemIconVisible(entry.itemHrid)"
                    class="h-4 w-4 shrink-0"
                    viewBox="0 0 50 50"
                    aria-hidden="true"
                  >
                    <use :href="itemIconHref(entry.itemHrid)"></use>
                  </svg>
                  <span class="max-w-[160px] truncate">{{ getItemName(entry.itemHrid, entry.itemHrid) }}</span>
                </span>
              </div>
              <span v-else class="text-[11px] text-muted-foreground">—</span>
            </TableCell>
            <TableCell class="px-2 py-3 text-foreground">
              <span
                :class="
                  Number(row.xpPerHour) === maxAdvisorRowMetrics.xpPerHour ? maxMetricValueClass : metricValueClass
                "
              >
                {{ formatAdvisorCompactValue(row.xpPerHour) }}
              </span>
            </TableCell>
            <TableCell class="px-2 py-3 text-foreground">
              <span
                :class="
                  Number(row.killsPerHour) === maxAdvisorRowMetrics.killsPerHour
                    ? maxMetricValueClass
                    : metricValueClass
                "
              >
                {{ formatMetric(row.killsPerHour, 1) }}
              </span>
            </TableCell>
            <TableCell class="px-2 py-3 text-foreground">{{ formatMetric(row.deathsPerHour, 2) }}</TableCell>
            <TableCell class="px-2 py-3">
              <div class="flex flex-wrap items-center gap-2">
                <span class="rounded-md border border-primary/40 bg-primary/10 px-2.5 py-1 text-xs text-primary">
                  {{ formatMetric(row.finalScore, 1) }}
                </span>
                <span
                  v-if="row.isRefined"
                  class="rounded-md border border-success/40 bg-success/10 px-2.5 py-1 text-[11px] text-success"
                >
                  {{ t('common:advisor.confidence', 'Confidence') }} {{ formatMetric(row.confidenceScore, 0) }}%
                </span>
                <span
                  v-else
                  class="rounded-md border border-border bg-muted/40 px-2.5 py-1 text-[11px] text-foreground/85"
                >
                  {{ t('common:advisor.quick', 'Quick') }}
                </span>
              </div>
              <p class="mt-1 text-[11px] text-muted-foreground">
                {{
                  row.isRefined
                    ? t('common:advisor.refinedRounds', 'Refined {done}/{total} rounds', {
                        done: row.successfulRounds,
                        total: row.refineRounds,
                      })
                    : t('common:advisor.singlePass', 'Single quick pass')
                }}
              </p>
            </TableCell>
            <TableCell class="px-2 py-3">
              <div class="flex max-w-[240px] flex-wrap gap-1.5">
                <span
                  v-for="reason in row.reasons"
                  :key="reason"
                  class="rounded-md border border-border bg-muted/40 px-2.5 py-1 text-[11px] text-foreground"
                >
                  {{ getReasonLabel(reason) }}
                </span>
              </div>
            </TableCell>
            <TableCell v-if="!isIroncowGameMode" class="px-2 py-3 text-right">
              <button type="button" class="button-secondary" @click="applyToHome(row)">
                {{ t('common:advisor.applyToHome', 'Apply to Home') }}
              </button>
            </TableCell>
          </TableRow>
        </TableBody>
      </Table>
    </div>

    <!-- 已有扫描结果时修改目标掉落物品：弹窗提醒先清空结果；确认后清空当前
         结果并应用本次修改，取消（X / Esc / 遮罩）则保留结果与原选择。 -->
    <BaseModal
      :open="dropItemsResultsDialogOpen"
      :title="t('common:advisor.dropItemsResultsTitle', 'Scan results exist')"
      @close="cancelDropItemsResultsDialog"
    >
      <p>
        {{
          t(
            'common:advisor.dropItemsResultsBody',
            'You already have scan results. Clear them before changing target drop items.',
          )
        }}
      </p>
      <p class="text-xs text-muted-foreground">
        {{
          t(
            'common:advisor.dropItemsResultsHint',
            'Confirm to clear the current results and apply this change; cancel keeps the existing results.',
          )
        }}
      </p>
      <div class="flex justify-end gap-2 pt-1">
        <button type="button" class="button-secondary" @click="cancelDropItemsResultsDialog">
          {{ t('common:vue.common.cancel', 'Cancel') }}
        </button>
        <button
          type="button"
          class="button-danger"
          data-advisor-drop-items-results-confirm
          @click="confirmClearAdvisorResultsForDropItems"
        >
          {{ t('common:advisor.dropItemsResultsConfirm', 'Clear results & apply') }}
        </button>
      </div>
    </BaseModal>
  </section>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { Check, ChevronDown, Play, Search, Settings2, Sparkles, Square, X } from '@lucide/vue';
import { buildAdvisorCandidates } from '../../services/advisorDomain.js';
import { actionDetailIndex as actionDetailMap } from '../../shared/gameDataIndex.js';
import { formatAdvisorCompactValue, formatAdvisorDailyProfitValue } from '../../services/advisorFormatting.js';
import { useSimulatorStore } from '../../stores/simulatorStore.js';
import {
  ADVISOR_GOAL_PRESET_BALANCED,
  ADVISOR_GOAL_PRESET_CUSTOM,
  ADVISOR_GOAL_PRESET_IRONCOW,
  ADVISOR_GOAL_PRESET_PROFIT,
  ADVISOR_GOAL_PRESET_SAFE,
  ADVISOR_GOAL_PRESET_XP,
  ADVISOR_IRONCOW_WEIGHT_SUM_TOLERANCE,
  resolveAdvisorWeights,
} from '../../services/advisorScoring.js';
import { buildAdvisorDropItemOptions } from '../../services/advisorDropItems.js';
import { GAME_MODE_IRONCOW } from '../../services/gameMode.js';
import { normalizeIroncowDropItemWeight } from '../../services/ironcowEfficiency.js';
import { ensureItemIconSymbols, hasItemIconSymbol, itemIconHref } from '../../services/itemIconSprite.js';
import { useGameDataText } from '../composables/useGameDataText.js';
import { useI18nText } from '../composables/useI18nText.js';
import BaseModal from '../components/BaseModal.vue';
import DisclosurePanel from '../components/DisclosurePanel.vue';
import IroncowAdvisorTargets from '../components/ironcow/IroncowAdvisorTargets.vue';
import IroncowAdvisorReport from '../components/ironcow/IroncowAdvisorReport.vue';
import { NumberField } from '../components/ui/number-field/index.js';
import { buildAdvisorRuntimePhaseText } from '../advisorRuntimePresentation.js';

const simulator = useSimulatorStore();
const router = useRouter();
const { t } = useI18nText();
const a = (key, data) => t(`common:advisor.${key}`, key, data);
const { getActionName, getItemName, getItemNameEn, getOfficialGameText } = useGameDataText();
const applyStatus = ref('');

const metricValueClass = 'inline-flex items-center rounded-md border border-transparent px-2.5 py-1 tabular-nums';

const maxMetricValueClass = `${metricValueClass} border-primary/40 bg-primary/10 font-semibold text-primary shadow-sm`;

// 标准模式仍可独立选择铁牛评分。只有全局铁牛模式使用精简布局。
const isIroncowGameMode = computed(() => simulator.gameMode === GAME_MODE_IRONCOW);

const presetOptions = computed(() => {
  const options = [
    { value: ADVISOR_GOAL_PRESET_BALANCED, label: t('common:advisor.presetBalanced', 'Balanced') },
    { value: ADVISOR_GOAL_PRESET_PROFIT, label: t('common:advisor.presetProfit', 'Profit') },
    { value: ADVISOR_GOAL_PRESET_XP, label: t('common:advisor.presetXp', 'XP') },
    { value: ADVISOR_GOAL_PRESET_SAFE, label: t('common:advisor.presetSafe', 'Safe') },
    { value: ADVISOR_GOAL_PRESET_CUSTOM, label: t('common:advisor.presetCustom', 'Custom') },
    { value: ADVISOR_GOAL_PRESET_IRONCOW, label: t('common:advisor.presetIroncow', 'Iron Cow') },
  ];
  return isIroncowGameMode.value ? options.filter((option) => option.value === ADVISOR_GOAL_PRESET_IRONCOW) : options;
});

const customInputFields = computed(() => [
  { key: 'profitPerHour', label: t('common:advisor.dailyProfit', 'Daily Profit') },
  { key: 'xpPerHour', label: t('common:advisor.xpPerHour', 'XP/h') },
]);

const ironcowInputFields = computed(() => [
  { key: 'efficiency', label: t('common:advisor.efficiencyPerHour', 'Efficiency') },
  { key: 'quantity', label: t('common:advisor.weightedDropsPerHour', 'Weighted Drops/h') },
  { key: 'safety', label: t('common:advisor.safety', 'Safety') },
  { key: 'xp', label: t('common:advisor.xpPerHour', 'XP/h') },
]);

const isCustomGoal = computed(() => simulator.advisor.goalPreset === ADVISOR_GOAL_PRESET_CUSTOM);
const isIroncowGoal = computed(() => simulator.advisor.goalPreset === ADVISOR_GOAL_PRESET_IRONCOW);

const resolvedDisplayWeights = computed(() =>
  resolveAdvisorWeights(
    simulator.advisor.goalPreset,
    simulator.advisor.customWeights,
    simulator.advisor.ironcowWeights,
  ),
);

function weightInputValue(key) {
  if (isCustomGoal.value) {
    return customWeightDraft[key] ?? 0;
  }
  return roundTo(resolvedDisplayWeights.value[key] ?? 0, 2);
}

function onCustomWeightInput(key, event) {
  if (!isCustomGoal.value) {
    return;
  }
  const rawValue = event.target?.value;
  const value = Number(rawValue);
  // 清空/非法输入视为放弃本次编辑：保留草稿旧值，不写 0。注意 number 输入
  // 清空后 .value 为 ''，Number('') === 0 而非 NaN，必须单独排除，否则清空
  // 收益框后 change 会以 0 权重触发破坏性归一化（经验权重被放大到 0.9）。
  if (rawValue == null || String(rawValue).trim() === '' || !Number.isFinite(value)) {
    return;
  }
  customWeightDraft[key] = value;
}

function onCustomWeightChange() {
  if (isCustomGoal.value) {
    applyCustomWeights();
  }
}

const summaryWeightFields = computed(() => {
  if (isIroncowGoal.value) {
    return [
      { key: 'efficiency', label: t('common:advisor.efficiencyPerHour', 'Efficiency') },
      { key: 'quantity', label: t('common:advisor.weightedDropsPerHour', 'Weighted Drops/h') },
      { key: 'safety', label: t('common:advisor.safety', 'Safety') },
      { key: 'xp', label: t('common:advisor.xpPerHour', 'XP/h') },
    ];
  }
  return [
    { key: 'profitPerHour', label: t('common:advisor.dailyProfit', 'Daily Profit') },
    { key: 'xpPerHour', label: t('common:advisor.xpPerHour', 'XP/h') },
    { key: 'safety', label: t('common:advisor.safety', 'Safety') },
  ];
});

const filterDraft = reactive({
  includeSoloZones: false,
  includeGroupZones: true,
  refineTopEnabled: true,
  refineTopCount: 8,
  refineRounds: 20,
  quickRounds: 3,
  dropItemHrids: [],
  dropItemWeights: {},
});

const customWeightDraft = reactive({
  profitPerHour: 0.484615,
  xpPerHour: 0.415385,
  safety: 0.1,
});

// 铁牛四维权重草稿：效率 / 数量 / 安全 / 经验，应用前由 UI 校验四者之和恰为 1。
const ironcowWeightDraft = reactive({
  efficiency: 0.35,
  quantity: 0.35,
  safety: 0.15,
  xp: 0.15,
});

function roundTo(value, digits = 2) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) {
    return 0;
  }
  return Number(numeric.toFixed(digits));
}

// 草稿同步：verbatim（源为持久化的原始输入 customWeightInputs，用户口径）直写
// 原值——刷新后输入框回显用户键入的 0.6/0.1234，不引入取整改写；非 verbatim
// 源（归一化 customWeights，旧载荷/从未应用过自定义权重时的回退）沿用 roundTo
// 2 位显示清理，维持历史显示口径。任一字段非法时保留草稿旧值（服务层已清洗，
// 此处仅防御；旧实现 roundTo(非有限数) 会写 0）。
function syncCustomWeightDraft(source, verbatim = false) {
  const safeSource = source || {};
  const readWeight = (key) => {
    const incoming = Number(safeSource[key] ?? customWeightDraft[key]);
    if (!Number.isFinite(incoming)) {
      return customWeightDraft[key];
    }
    return verbatim ? incoming : roundTo(incoming, 2);
  };
  customWeightDraft.profitPerHour = readWeight('profitPerHour');
  customWeightDraft.xpPerHour = readWeight('xpPerHour');
  const safetyValue = Number(safeSource.safety ?? customWeightDraft.safety ?? 0.1);
  customWeightDraft.safety = Number.isFinite(safetyValue) ? safetyValue : 0.1;
}

// 直接回显 store 值（不取整）：3 位小数输入（0.333/0.334/0.333）应用后回显与
// 输入一致，否则 0.333 会被取整成 0.33，显示与 store 口径自相矛盾。
// store 值恒为有限数（服务层已清洗），非法/缺失字段保留草稿旧值。
function syncIroncowWeightDraft(source) {
  const safeSource = source || {};
  const readWeight = (key) => {
    const incoming = Number(safeSource[key] ?? ironcowWeightDraft[key]);
    return Number.isFinite(incoming) ? incoming : ironcowWeightDraft[key];
  };
  ironcowWeightDraft.efficiency = readWeight('efficiency');
  ironcowWeightDraft.quantity = readWeight('quantity');
  ironcowWeightDraft.safety = readWeight('safety');
  ironcowWeightDraft.xp = readWeight('xp');
}

function syncFilterDraft(source) {
  const safeSource = source || {};
  filterDraft.includeSoloZones = Boolean(safeSource.includeSoloZones);
  filterDraft.includeGroupZones = safeSource.includeGroupZones !== false;
  filterDraft.refineTopEnabled = safeSource.refineTopEnabled !== false;
  filterDraft.refineTopCount = Number(safeSource.refineTopCount ?? filterDraft.refineTopCount);
  filterDraft.refineRounds = Number(safeSource.refineRounds ?? filterDraft.refineRounds);
  filterDraft.quickRounds = Number(safeSource.quickRounds ?? filterDraft.quickRounds);
  filterDraft.dropItemHrids = Array.isArray(safeSource.dropItemHrids) ? [...safeSource.dropItemHrids] : [];
  filterDraft.dropItemWeights =
    safeSource.dropItemWeights && typeof safeSource.dropItemWeights === 'object'
      ? { ...safeSource.dropItemWeights }
      : {};
}

watch(
  () => simulator.advisor.filters,
  (value) => {
    syncFilterDraft(value);
  },
  { deep: true, immediate: true },
);

// 草稿回源优先级（G3 2026-09-05 修复）：持久化的原始输入 customWeightInputs
// （用户口径，apply 时随设置落盘）> 归一化 customWeights（引擎口径，旧载荷
// 回退并沿用 roundTo 显示清理）——刷新后输入框回显用户键入的 0.6/0.42 而非
// roundTo(归一化值) 的 0.53，消除跨会话口径跳变；预设往返（custom → 其他 →
// custom）同理保留用户键入值。
function resolveCustomDraftSource(normalizedWeights) {
  const rawInputs = simulator.advisor.customWeightInputs;
  const rawProfit = Number(rawInputs?.profitPerHour);
  const rawXp = Number(rawInputs?.xpPerHour);
  if (Number.isFinite(rawProfit) && Number.isFinite(rawXp)) {
    return { source: rawInputs, verbatim: true };
  }
  return { source: normalizedWeights, verbatim: false };
}

// 自定义权重草稿同步守卫：仅在「首次（immediate，覆盖持久化恢复场景）」与
// 「非自定义预设」时回写。自定义模式下每个字段 blur 都会触发
// applyCustomWeights → store.customWeights 被归一化中间值整体替换，deep watch
// 若继续回写草稿，会把输入框改写成中间值（输入 0.6 blur 后立即变 0.53，多字段
// 连续输入的比例被破坏），故 isCustomGoal 时跳过，保留用户正在编辑的草稿。
let customWeightDraftSyncedOnce = false;
watch(
  () => simulator.advisor.customWeights,
  (value) => {
    const { source, verbatim } = resolveCustomDraftSource(value);
    if (!customWeightDraftSyncedOnce) {
      customWeightDraftSyncedOnce = true;
      syncCustomWeightDraft(source, verbatim);
      return;
    }
    if (isCustomGoal.value) {
      return;
    }
    syncCustomWeightDraft(source, verbatim);
  },
  { deep: true, immediate: true },
);

watch(
  () => simulator.advisor.ironcowWeights,
  (value) => {
    syncIroncowWeightDraft(value);
  },
  { deep: true, immediate: true },
);

// 铁牛模式：目标掉落物品多选面板。候选与清洗都在服务层
//（buildAdvisorDropItemOptions / updateAdvisorFilters），这里只负责
// 展示、搜索与选择状态。
const dropItemSearchQuery = ref('');
const dropItemIconRevision = ref(0);
let dropItemIconLoadQueue = Promise.resolve(0);

const dropItemEntries = computed(() =>
  buildAdvisorDropItemOptions({
    includeSoloZones: filterDraft.includeSoloZones,
    includeGroupZones: filterDraft.includeGroupZones,
  }).map(({ itemHrid }) => ({
    itemHrid,
    name: getItemName(itemHrid, itemHrid),
    nameZh: getOfficialGameText('itemNames', itemHrid, itemHrid, { language: 'zh' }),
    nameEn: getItemNameEn(itemHrid),
  })),
);

const filteredDropItemEntries = computed(() => {
  const query = String(dropItemSearchQuery.value || '')
    .trim()
    .toLowerCase();
  const entries = dropItemEntries.value;
  if (!query) {
    return entries;
  }
  return entries.filter(
    (entry) =>
      entry.name.toLowerCase().includes(query) ||
      entry.nameZh.toLowerCase().includes(query) ||
      entry.nameEn.toLowerCase().includes(query) ||
      entry.itemHrid.toLowerCase().includes(query),
  );
});

const selectedDropItemHrids = computed(() =>
  Array.isArray(filterDraft.dropItemHrids) ? filterDraft.dropItemHrids.filter(Boolean) : [],
);

const selectedDropItemEntries = computed(() => {
  const inRangeHrids = new Set(dropItemEntries.value.map((entry) => entry.itemHrid));
  return selectedDropItemHrids.value.map((itemHrid) => ({
    itemHrid,
    name: getItemName(itemHrid, itemHrid),
    outOfRange: !inRangeHrids.has(itemHrid),
  }));
});

function isDropItemSelected(itemHrid) {
  return selectedDropItemHrids.value.includes(itemHrid);
}

// 选择变更：写入草稿并经 store 动作持久化（不自动扫描）。
// 运行中禁止修改；已有扫描结果时不直接放行，而是挂起本次修改并弹窗提醒
// （确认清空结果后才应用，见 confirmClearAdvisorResultsForDropItems）。
function applyDropItemSelection(nextHrids) {
  const safeHrids = Array.isArray(nextHrids) ? nextHrids : [];
  const cleanHrids = Array.from(new Set(safeHrids.map((hrid) => String(hrid || '').trim()).filter(Boolean)));
  if (!requestDropItemSelection(cleanHrids)) {
    return false;
  }
  filterDraft.dropItemHrids = [...cleanHrids];
  // 同步逐物品权重：新增物品默认 1，被移除物品的权重一并丢弃（服务层也会按
  // dropItemHrids 过滤，这里保持草稿与落盘口径一致）。
  const nextWeights = {};
  for (const hrid of cleanHrids) {
    nextWeights[hrid] = normalizeIroncowDropItemWeight(filterDraft.dropItemWeights?.[hrid]);
  }
  filterDraft.dropItemWeights = nextWeights;
  // 必须提交整份 filterDraft（与 runAdvisor 同形态），而非仅 dropItemHrids 补丁：
  // updateAdvisorFilters 会用「旧 store filters + patch」整体替换 filters，页面对
  // store filters 的深度 watch 随即回声 syncFilterDraft(store 值)——只传补丁会把
  // 用户尚未提交的范围开关/轮数草稿编辑静默回滚（solo 开关弹回 off → 所选物品变
  // 「不在当前扫描范围」划线 chip → 开始推荐时 candidates 被过滤为空 → NO_TARGETS）。
  // 整份提交后 store 与可见草稿收敛，回声同步退化为无害的 normalize 收敛。
  simulator.updateAdvisorFilters({ ...filterDraft });
  return true;
}

function setDropItemSelected(itemHrid, selected, event) {
  const current = [...selectedDropItemHrids.value];
  const index = current.indexOf(itemHrid);
  if (selected && index === -1) {
    current.push(itemHrid);
  } else if (!selected && index !== -1) {
    current.splice(index, 1);
  } else {
    return;
  }
  if (!applyDropItemSelection(current) && event?.target instanceof HTMLInputElement) {
    // 拒绝变更时回滚 checkbox 的 DOM 勾选态，保持视觉与数据一致。
    event.target.checked = isDropItemSelected(itemHrid);
  }
}

function removeSelectedDropItem(itemHrid) {
  applyDropItemSelection(selectedDropItemHrids.value.filter((hrid) => hrid !== itemHrid));
}

// 逐物品权重：默认 1，越大表示该物品在「加权产出 / 效率」里越重要。
// 权重参与扫描时的效率计算，改动后沿用同一次 updateAdvisorFilters 落盘，
// 旧结果会被 dropDataStale 标记（提示重新扫描），不清空用户已有结果。
function dropItemWeightValue(itemHrid) {
  return normalizeIroncowDropItemWeight(filterDraft.dropItemWeights?.[itemHrid]);
}

function onDropItemWeightChange(itemHrid, event) {
  // 冻结条件与 requestDropItemSelection / store updateAdvisorFilters 同口径：
  // scanInFlight 覆盖首扫动态导入窗口（isRunning 尚未置位）与停止后 worker
  // 收尾期（isRunning 已复位）。store 在窗口内静默拒绝写入且不置 dropDataStale，
  // 因此这里必须拒绝并把输入框回滚到当前生效值，避免「显示新值但实际未落盘」
  // 的静默丢失（与掉落物品选择路径的 DOM 回滚同口径）。
  if (isRunning.value || runtime.value?.scanInFlight) {
    if (event?.target) {
      event.target.value = String(dropItemWeightValue(itemHrid));
    }
    return;
  }
  const rawValue = event?.target?.value;
  const numeric = Number(rawValue);
  // 清空/非法/非正数一律回滚显示到当前生效值，不写入 0 权重。
  if (rawValue == null || String(rawValue).trim() === '' || !Number.isFinite(numeric) || numeric <= 0) {
    if (event?.target) {
      event.target.value = String(dropItemWeightValue(itemHrid));
    }
    return;
  }
  const weight = normalizeIroncowDropItemWeight(numeric);
  filterDraft.dropItemWeights = { ...filterDraft.dropItemWeights, [itemHrid]: weight };
  simulator.updateAdvisorFilters({ ...filterDraft });
  if (event?.target) {
    event.target.value = String(weight);
  }
}

function clearSelectedDropItems() {
  applyDropItemSelection([]);
}

function loadDropItemIcons(hrids = []) {
  const requestedHrids = Array.from(new Set(hrids.map((hrid) => String(hrid || '')).filter(Boolean)));
  // 两个图标 watch 的 getter 每次求值都返回新数组，搜索逐键/流式扫描逐批都会
  // 回调到这里；真正需要拉取的只有「尚未注入 sprite 符号」的物品。全部已注入
  // （含其他页面共享加载过）时直接短路：不再空转入队，也不自增 revision 触发
  // 无意义的整页重渲。
  const missingHrids = requestedHrids.filter((hrid) => !hasItemIconSymbol(hrid));
  if (missingHrids.length === 0) {
    return dropItemIconLoadQueue;
  }
  dropItemIconLoadQueue = dropItemIconLoadQueue
    .catch(() => 0)
    .then(() => ensureItemIconSymbols(missingHrids))
    .then(() => {
      // 仅当确实有新符号变得可见时才 bump revision 触发重渲；拉取失败或物品
      // 在官方 sprite 中本就不存在时不重渲（失败后符号仍缺失，下次触发可重试）。
      if (missingHrids.some((hrid) => hasItemIconSymbol(hrid))) {
        dropItemIconRevision.value += 1;
      }
      return 0;
    })
    .catch(() => 0);
  return dropItemIconLoadQueue;
}

function dropItemIconVisible(itemHrid) {
  void dropItemIconRevision.value;
  return hasItemIconSymbol(itemHrid);
}

watch(
  () => {
    if (!isIroncowGoal.value) {
      return [];
    }
    return [...filteredDropItemEntries.value.map((entry) => entry.itemHrid), ...selectedDropItemHrids.value];
  },
  (hrids) => {
    loadDropItemIcons(hrids);
  },
  { immediate: true },
);

const runtime = computed(() => simulator.advisor.runtime || {});
const isRunning = computed(() => Boolean(runtime.value?.isRunning));
const scanBusy = computed(() => Boolean(isRunning.value || runtime.value.scanInFlight));
const ironResults = ref(null);
function showIronResults() {
  ironResults.value?.focus({ preventScroll: true });
  ironResults.value?.scrollIntoView({ block: 'start' });
}
const scanFields = computed(() => [
  { key: 'quickRounds', label: 'quickRounds', max: 10 },
  ...(filterDraft.refineTopEnabled
    ? [
        { key: 'refineTopCount', label: 'refineCount', max: 32 },
        { key: 'refineRounds', label: 'refineRounds', max: 30 },
      ]
    : []),
]);
const ironCandidates = computed(() => buildAdvisorCandidates(filterDraft, ADVISOR_GOAL_PRESET_IRONCOW).length);
const scanBlock = computed(() => {
  if (!ironcowWeightSumValid.value) return 'weightSumError';
  if (!simulator.selectedPlayers.length) return 'errorNoPlayer';
  if (!filterDraft.includeSoloZones && !filterDraft.includeGroupZones) return 'chooseArea';
  if (!selectedDropItemHrids.value.length) return 'errorNoDropItems';
  if (!ironCandidates.value) return 'errorNoTargets';
  return '';
});
const ironFormat = {
  target: getTargetLabel,
  type: getContentTypeLabel,
  reason: getReasonLabel,
  metric: formatMetric,
  rate: formatDropRate,
  efficiency: getEfficiencyCellTitle,
  icon: dropItemIconVisible,
};
const displayRows = computed(() =>
  Array.isArray(simulator.advisor.refinedRows) && simulator.advisor.refinedRows.length > 0
    ? simulator.advisor.refinedRows
    : Array.isArray(simulator.advisor.quickRows)
      ? simulator.advisor.quickRows
      : [],
);

// 已有结果时的掉落物品修改确认：不再显示“结果基于旧数据”的横幅，而是弹窗
// 提醒「当前已有结果，需要清空当前结果才能继续操作」。确认后清空结果并应用
// 挂起的修改；取消（X / Esc / 遮罩 / 取消按钮）则丢弃本次修改。
const dropItemsResultsDialogOpen = ref(false);
let pendingDropItemSelection = null;

const advisorHasResults = computed(() => displayRows.value.length > 0);

function requestDropItemSelection(cleanHrids) {
  // 冻结条件与 store updateAdvisorFilters 守卫同口径：isRunning 之外还拦
  // scanInFlight（首扫动态导入窗口/停止后 worker 收尾期间，isRunning 已复位
  // 但 store 仍拒绝 filters 写入）。只查 isRunning 会出现「本函数放行、store
  // 拒绝」的分裂——applyDropItemSelection 返回 true 却未真正写入，勾选态随后
  // 被收尾同步回滚（视觉闪烁）。返回 false 可让 setDropItemSelected 即时回滚。
  if (isRunning.value || runtime.value?.scanInFlight) {
    // 运行中/扫描占用期间不允许添加/去除掉落物品（面板交互已禁用，此处兜底拦截）。
    return false;
  }
  if (advisorHasResults.value) {
    // 挂起本次修改，弹窗确认后再继续。
    pendingDropItemSelection = [...cleanHrids];
    dropItemsResultsDialogOpen.value = true;
    return false;
  }
  return true;
}

function cancelDropItemsResultsDialog() {
  dropItemsResultsDialogOpen.value = false;
  pendingDropItemSelection = null;
}

function confirmClearAdvisorResultsForDropItems() {
  const pending = pendingDropItemSelection;
  pendingDropItemSelection = null;
  dropItemsResultsDialogOpen.value = false;
  simulator.clearAdvisorResults();
  if (pending) {
    applyDropItemSelection(pending);
  }
}

// 结果表「掉落物品」列：为各行实际有掉落（rate > 0）的物品加载官方图标
// sprite，与物品面板共用 loadDropItemIcons 队列（串行合并、完成后经
// dropItemIconRevision 触发重渲，dropItemIconVisible 才开始显示图标）。
watch(
  () => {
    if (!isIroncowGoal.value) {
      return [];
    }
    const droppingHrids = [];
    for (const row of displayRows.value) {
      for (const [itemHrid, rate] of Object.entries(row?.dropRatesByItem || {})) {
        if (Number(rate) > 0) {
          droppingHrids.push(itemHrid);
        }
      }
    }
    return droppingHrids;
  },
  (hrids) => {
    loadDropItemIcons(hrids);
  },
  { immediate: true },
);
const maxAdvisorRowMetrics = computed(() => {
  const rows = displayRows.value;
  let maxProfitPerHour = null;
  let maxXpPerHour = null;
  let maxKillsPerHour = null;
  let maxDropsPerHour = null;
  let maxEfficiencyPerHour = null;
  let maxWeightedDropsPerHour = null;

  for (const row of rows) {
    const profitPerHour = Number(row?.profitPerHour);
    if (Number.isFinite(profitPerHour) && (maxProfitPerHour == null || profitPerHour > maxProfitPerHour)) {
      maxProfitPerHour = profitPerHour;
    }

    const xpPerHour = Number(row?.xpPerHour);
    if (Number.isFinite(xpPerHour) && (maxXpPerHour == null || xpPerHour > maxXpPerHour)) {
      maxXpPerHour = xpPerHour;
    }

    const killsPerHour = Number(row?.killsPerHour);
    if (Number.isFinite(killsPerHour) && (maxKillsPerHour == null || killsPerHour > maxKillsPerHour)) {
      maxKillsPerHour = killsPerHour;
    }

    const dropsPerHour = Number(row?.dropsPerHour);
    if (Number.isFinite(dropsPerHour) && (maxDropsPerHour == null || dropsPerHour > maxDropsPerHour)) {
      maxDropsPerHour = dropsPerHour;
    }

    const efficiencyPerHour = Number(row?.efficiencyPerHour);
    if (
      Number.isFinite(efficiencyPerHour) &&
      (maxEfficiencyPerHour == null || efficiencyPerHour > maxEfficiencyPerHour)
    ) {
      maxEfficiencyPerHour = efficiencyPerHour;
    }

    const weightedDropsPerHour = Number(row?.weightedDropsPerHour);
    if (
      Number.isFinite(weightedDropsPerHour) &&
      (maxWeightedDropsPerHour == null || weightedDropsPerHour > maxWeightedDropsPerHour)
    ) {
      maxWeightedDropsPerHour = weightedDropsPerHour;
    }
  }

  return {
    profitPerHour: maxProfitPerHour,
    xpPerHour: maxXpPerHour,
    killsPerHour: maxKillsPerHour,
    dropsPerHour: maxDropsPerHour,
    efficiencyPerHour: maxEfficiencyPerHour,
    weightedDropsPerHour: maxWeightedDropsPerHour,
  };
});

// 结果表手动排序：纯前端排序（不重跑模拟），默认（未排序）沿用综合分名次；
// 开始新扫描时通过 resetAdvisorSort 恢复默认。
const sortState = ref({ key: '', direction: 'desc' });
const ADVISOR_SORT_COLUMN_KEYS = [
  'rank',
  'type',
  'target',
  'difficulty',
  'profitPerHour',
  'dropsPerHour',
  'efficiencyPerHour',
  'weightedDropsPerHour',
  'xpPerHour',
  'killsPerHour',
  'deathsPerHour',
  'finalScore',
];

function resolveAdvisorSortValue(row, columnKey) {
  switch (columnKey) {
    case 'rank':
      return Number(row?.rank);
    case 'type':
      return getContentTypeLabel(row);
    case 'target':
      return getTargetLabel(row);
    case 'difficulty':
      return Number(row?.difficultyTier);
    case 'profitPerHour':
    case 'dropsPerHour':
    case 'efficiencyPerHour':
    case 'weightedDropsPerHour':
    case 'xpPerHour':
    case 'killsPerHour':
    case 'deathsPerHour':
    case 'finalScore':
      return Number(row?.[columnKey]);
    default:
      return 0;
  }
}

const sortedRows = computed(() => {
  const rows = displayRows.value;
  const columnKey = sortState.value.key;
  if (!columnKey || !ADVISOR_SORT_COLUMN_KEYS.includes(columnKey)) {
    return rows;
  }
  const factor = sortState.value.direction === 'asc' ? 1 : -1;
  return [...rows].sort((rowA, rowB) => {
    const valueA = resolveAdvisorSortValue(rowA, columnKey);
    const valueB = resolveAdvisorSortValue(rowB, columnKey);
    if (typeof valueA === 'string' || typeof valueB === 'string') {
      return String(valueA).localeCompare(String(valueB)) * factor;
    }
    const numericA = Number.isFinite(valueA) ? valueA : 0;
    const numericB = Number.isFinite(valueB) ? valueB : 0;
    if (numericA < numericB) {
      return -factor;
    }
    if (numericA > numericB) {
      return factor;
    }
    return 0;
  });
});

function toggleAdvisorSort(columnKey) {
  if (sortState.value.key === columnKey) {
    sortState.value = { key: columnKey, direction: sortState.value.direction === 'desc' ? 'asc' : 'desc' };
    return;
  }
  sortState.value = { key: columnKey, direction: 'desc' };
}

function resetAdvisorSort() {
  sortState.value = { key: '', direction: 'desc' };
}

function advisorSortIndicator(columnKey) {
  if (sortState.value.key !== columnKey) {
    return '';
  }
  return sortState.value.direction === 'asc' ? '▲' : '▼';
}
const topCardsWithRows = computed(() => {
  const rowById = new Map(displayRows.value.map((row) => [row.id, row]));
  return (simulator.advisor.topCards || []).map((card) => ({
    ...card,
    title: getTopCardTitle(card.titleKey),
    row: rowById.get(card.rowId) || null,
  }));
});
const pricingModeText = computed(() => {
  const consumable = String(simulator.pricing?.consumableMode || 'ask').toUpperCase();
  const drops = String(simulator.pricing?.dropMode || 'bid').toUpperCase();
  return `${t('common:advisor.pricing', 'Pricing')}: ${consumable}/${drops}`;
});
const selectedPlayersLabel = computed(() => {
  const names = simulator.selectedPlayers.map((player) => player.name || `Player ${player.id}`);
  return `${t('common:advisor.players', 'Players')}: ${names.join(', ') || t('common:advisor.none', 'None')}`;
});
const metricPlayerLabel = computed(() => {
  const name = String(simulator.advisor.metricPlayerName || simulator.resolvedAdvisorMetricPlayer?.name || '').trim();
  return `${t('common:advisor.metricPlayer', 'Metric Player')}: ${name || t('common:advisor.none', 'None')}`;
});
const runtimeStatusText = computed(() => {
  if (isRunning.value) {
    return `${t('common:advisor.status', 'Status')}: ${runtimePhaseText.value}`;
  }
  if (String(runtime.value?.phase || 'idle') === 'cancelled') {
    return `${t('common:advisor.status', 'Status')}: ${runtimePhaseText.value}`;
  }
  if (runtime.value?.lastRunAt) {
    return `${t('common:advisor.lastRun', 'Last Run')}: ${new Date(runtime.value.lastRunAt).toLocaleString()}`;
  }
  return `${t('common:advisor.status', 'Status')}: ${t('common:advisor.idle', 'Idle')}`;
});
const runtimePhaseText = computed(() => buildAdvisorRuntimePhaseText(runtime.value, t));
const customWeightSummaryText = computed(
  () =>
    `${t('common:advisor.normalizedWeights', 'Normalized weights')}: ` +
    summaryWeightFields.value
      .map((field) => `${field.label} ${formatMetric(resolvedDisplayWeights.value[field.key], 2)}`)
      .join(' · '),
);
const advisorErrorText = computed(() => {
  const raw = String(simulator.advisor.error || '').trim();
  if (!raw) {
    return '';
  }

  const knownMap = {
    'Another simulation is already running.': t('common:advisor.errorBusy', 'Another simulation is already running.'),
    'Please select at least one player.': t('common:advisor.errorNoPlayer', 'Please select at least one player.'),
    'Unable to build player simulation data.': t(
      'common:advisor.errorBuildPlayer',
      'Unable to build player simulation data.',
    ),
    'No advisor targets available for the current filters.': t(
      'common:advisor.errorNoTargets',
      'No advisor targets available for the current filters.',
    ),
    'Advisor scan did not produce any successful result.': t(
      'common:advisor.errorNoSuccess',
      'Advisor scan did not produce any successful result.',
    ),
    'Please select at least one target drop item.': t(
      'common:advisor.errorNoDropItems',
      'Please select at least one target drop item.',
    ),
  };
  if (knownMap[raw]) {
    return knownMap[raw];
  }

  const quickMatch = raw.match(/^(\d+) target\(s\) failed during quick scan\. Showing successful results only\.$/);
  if (quickMatch) {
    return t(
      'common:advisor.errorPartialQuick',
      '{{count}} target(s) failed during quick scan. Showing successful results only.',
      {
        count: Number(quickMatch[1] || 0),
      },
    );
  }

  const refineMatch = raw.match(/^(\d+) target\(s\) failed during refine step\. Showing successful results only\.$/);
  if (refineMatch) {
    return t(
      'common:advisor.errorPartialRefine',
      '{{count}} target(s) failed during refine step. Showing successful results only.',
      {
        count: Number(refineMatch[1] || 0),
      },
    );
  }

  return raw;
});

const tableSummaryText = computed(() => {
  const rows = displayRows.value;
  if (rows.length === 0) {
    return t('common:advisor.tableEmpty', 'No ranked rows yet.');
  }
  const refinedCount = rows.filter((row) => row.isRefined).length;
  return t('common:advisor.tableSummary', '{rows} rows ranked, {refined} validated by refine step.', {
    rows: rows.length,
    refined: refinedCount,
  });
});

function getTopCardTitle(titleKey) {
  const titleMap = {
    best_overall: t('common:advisor.bestOverall', 'Best Overall'),
    best_profit: t('common:advisor.bestProfit', 'Best Profit'),
    best_xp: t('common:advisor.bestXp', 'Best XP'),
    safest: t('common:advisor.safest', 'Safest'),
    best_drops: t('common:advisor.bestDrops', 'Best Drops'),
    best_efficiency: t('common:advisor.bestEfficiency', 'Best Efficiency'),
    best_quantity: t('common:advisor.bestQuantity', 'Best Quantity'),
  };
  return titleMap[titleKey] || titleKey;
}

function getTargetLabel(row) {
  const hrid = String(row?.targetHrid || '');
  const fallback = String(row?.targetName || hrid || '-');
  if (!hrid) {
    return fallback;
  }
  const defaultLabel = String(actionDetailMap?.[hrid]?.name || fallback);
  return getActionName(hrid, defaultLabel);
}

function getContentTypeLabel(row) {
  const category = String(row?.category || row?.targetType || 'zone');
  if (category === 'solo_zone') {
    return t('common:advisor.soloZone', 'Solo Zone');
  }
  if (category === 'group_zone') {
    return t('common:advisor.groupZone', 'Group Zone');
  }
  return t('common:advisor.soloZone', 'Solo Zone');
}

function getDifficultyLabel(row) {
  return t('common:advisor.difficultyTier', 'Tier {level}', { level: row?.difficultyTier ?? 0 });
}

function getReasonLabel(reason) {
  const reasonMap = {
    top_profit: t('common:advisor.reasonTopProfit', 'Top Profit'),
    top_xp: t('common:advisor.reasonTopXp', 'Top XP'),
    safest: t('common:advisor.reasonSafest', 'Safest'),
    top_pick: t('common:advisor.reasonTopPick', 'Top Pick'),
    top_drops: t('common:advisor.reasonTopDrops', 'Top Drops'),
    top_efficiency: t('common:advisor.reasonTopEfficiency', 'Top Efficiency'),
    top_quantity: t('common:advisor.reasonTopQuantity', 'Top Quantity'),
    validated: t('common:advisor.reasonValidated', 'Validated'),
  };
  return reasonMap[reason] || reason;
}

// 「加权产出/h」列的原生 title 提示：分物品明细（本地化名称 ×权重: 每小时数量）。
function getDropsCellTitle(row) {
  const dropRatesByItem = row?.dropRatesByItem;
  if (!dropRatesByItem || typeof dropRatesByItem !== 'object' || Array.isArray(dropRatesByItem)) {
    return '';
  }
  const weights = row?.dropItemWeights && typeof row.dropItemWeights === 'object' ? row.dropItemWeights : {};
  return Object.entries(dropRatesByItem)
    .map(([itemHrid, rate]) => {
      const weight = Number(weights[itemHrid] ?? 1);
      return `${getItemName(itemHrid, itemHrid)} ×${formatDropRate(weight)}: ${formatDropRate(rate)}/h`;
    })
    .join('\n');
}

// 效率列副标题：每 1 小时战斗需要额外投入多少小时生产食物/饮料。
function formatProductionHours(row) {
  const hours = Number(row?.productionHoursPerCombatHour);
  if (!Number.isFinite(hours) || hours <= 0) {
    return t('common:advisor.productionHoursNone', 'No consumables');
  }
  return t('common:advisor.productionHoursShort', '+{hours}h production', { hours: hours.toFixed(2) });
}

// 效率列明细：战斗 / 食物生产 / 饮料生产 / 总工时 / 加权产出，以及战利品原料提示。
function getEfficiencyCellTitle(row) {
  const foodHours = Number(row?.foodProductionSecondsPerHour || 0) / 3600;
  const drinkHours = Number(row?.drinkProductionSecondsPerHour || 0) / 3600;
  const weightedDrops = Number(row?.weightedDropsPerHour || 0);
  const totalHours = Number(row?.totalHoursPerCombatHour || 1);
  const lines = [
    `${t('common:advisor.efficiencyCombatHours', 'Combat')}: 1.000h`,
    `${t('common:advisor.efficiencyFoodHours', 'Food production')}: ${foodHours.toFixed(3)}h`,
    `${t('common:advisor.efficiencyDrinkHours', 'Drink production')}: ${drinkHours.toFixed(3)}h`,
    `${t('common:advisor.efficiencyTotalHours', 'Total time')}: ${totalHours.toFixed(3)}h`,
    `${t('common:advisor.weightedDropsPerHour', 'Weighted Drops/h')}: ${formatDropRate(weightedDrops)}`,
  ];
  const unresolved = Array.isArray(row?.unresolvedProductionInputHrids) ? row.unresolvedProductionInputHrids : [];
  if (unresolved.length > 0) {
    lines.push(
      t('common:advisor.efficiencyLootInputs', '{count} loot-only ingredients counted as 0h', {
        count: unresolved.length,
      }),
    );
  }
  // 无法自给的消耗品按 0 工时计入会让效率虚高：逐个列名标出（契约见
  // ironcowProductionCost.computeIroncowConsumableProduction 的注释）。
  const unproducible = Array.isArray(row?.unproducibleConsumableHrids) ? row.unproducibleConsumableHrids : [];
  if (unproducible.length > 0) {
    lines.push(
      t('common:advisor.efficiencyUnproducibleConsumables', 'Not self-producible (0h counted): {items}', {
        items: unproducible.map((itemHrid) => getItemName(itemHrid, itemHrid)).join(', '),
      }),
    );
  }
  return lines.join('\n');
}

// 「掉落物品」列：dropRatesByItem 固定含全部所选物品（无掉落记 0），
// 这里只取实际有掉落（rate > 0）的物品，按速率降序、hrid 升序渲染徽章。
function getDroppingItems(row) {
  const dropRatesByItem = row?.dropRatesByItem;
  if (!dropRatesByItem || typeof dropRatesByItem !== 'object' || Array.isArray(dropRatesByItem)) {
    return [];
  }
  const entries = [];
  for (const [itemHrid, rawRate] of Object.entries(dropRatesByItem)) {
    const rate = Number(rawRate);
    if (!Number.isFinite(rate) || rate <= 0) {
      continue;
    }
    entries.push({ itemHrid, rate });
  }
  return entries.sort((left, right) => right.rate - left.rate || left.itemHrid.localeCompare(right.itemHrid));
}

function getDroppingItemTitle(entry) {
  return `${getItemName(entry.itemHrid, entry.itemHrid)}: ${formatDropRate(entry.rate)}/h`;
}

function formatMetric(value, digits = 0) {
  const numeric = Number(value || 0);
  return new Intl.NumberFormat(undefined, {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits > 0 ? Math.min(digits, 1) : 0,
  }).format(numeric);
}

// 「掉落/h」专用格式化：常规值保持 2 位小数；非零但 < 0.01 的极低速率改用
// 2 位有效数字（0.00043 → "0.00043"），避免 boss 专属/负掉率开门类物品
//（如高级魔法护符 ~0.0004/h）被格式化成 "0.0" 而无法与真 0 区分
//（2026-09-03 实测）。恰为 0 的行仍显示 "0.0"——那是真不掉，而非显示截断。
function formatDropRate(value) {
  const numeric = Number(value || 0);
  if (numeric > 0 && numeric < 0.01) {
    return new Intl.NumberFormat(undefined, { maximumSignificantDigits: 2 }).format(numeric);
  }
  return formatMetric(numeric, 2);
}

function setPreset(preset) {
  // 扫描运行中禁止切换预设（按钮已禁用，此处兜底拦截）：流式结果按扫描开始
  // 时的快照排名，运行中变更会造成排名口径分裂与额外落盘。
  if (isRunning.value) {
    return;
  }
  applyStatus.value = '';
  // 用户手动切到非铁牛预设即视为已自行选择口径：清空铁牛自动切换前的快照，
  // 退出铁牛态时不再回退（避免覆盖用户手选）。
  if (preset !== ADVISOR_GOAL_PRESET_IRONCOW) {
    simulator.advisor.goalPresetBeforeIroncow = '';
  }
  // 切入铁牛模式时把权重草稿重置为上次已应用的合法权重，避免残留半输入状态。
  if (preset === ADVISOR_GOAL_PRESET_IRONCOW) {
    syncIroncowWeightDraft(simulator.advisor.ironcowWeights);
  }
  simulator.rerankAdvisorResults({
    goalPreset: preset,
    customWeights: preset === ADVISOR_GOAL_PRESET_CUSTOM ? customWeightDraft : simulator.advisor.customWeights,
    // 切入自定义时把草稿快照（用户口径原始输入）随 rerank 一并落盘（G3 修复）：
    // 刷新后 watch 回源优先读它，输入框回显用户键入值而非归一化中间值。
    customWeightInputs: preset === ADVISOR_GOAL_PRESET_CUSTOM ? { ...customWeightDraft } : undefined,
  });
}

// 自定义权重应用：草稿原值透传，apply 时不对草稿做任何原地改写（2026-09-05
// 修复：旧 Math.max(0, roundTo(·,2)) 会把 0.1234 blur 后改写成 0.12，与铁牛
// 「有限非负保留原值」及 onCustomWeightInput 不取整写入的口径相悖）。用户编辑
// 仅经 onCustomWeightInput 的有限值守卫进入草稿（初始化/切预设另经
// syncCustomWeightDraft 回写）；负值等边界由服务层 normalizeAdvisorWeights
// 统一钳制（Math.max(0, ·)），与 setPreset 切入 custom 时原值透传草稿的既有路径一致。
function applyCustomWeights() {
  // 扫描运行中禁止应用权重（输入已禁用，此处兜底拦截，理由同 setPreset）。
  if (isRunning.value) {
    return;
  }
  simulator.rerankAdvisorResults({
    goalPreset: ADVISOR_GOAL_PRESET_CUSTOM,
    customWeights: customWeightDraft,
    // 草稿快照（用户口径原始输入）随应用落盘（G3 2026-09-05 修复）：刷新后
    // 输入框回显用户键入的 0.6/0.42，而非归一化值取整出的 0.53。
    customWeightInputs: { ...customWeightDraft },
  });
  // 不再把归一化后的 store 权重回写草稿（rerank + 持久化保留）：多字段连续输入
  // 时中间归一化值会破坏草稿比例——草稿归用户编辑所有，store 归排名消费，
  // 草稿初始化场景已由 watch 首次同步与切预设路径覆盖。
}

// 铁牛权重草稿的统一清洗口径：有限且非负则保留原值（不取整），否则按 0 计。
// 输入（onIroncowWeightInput）、实时校验（ironcowWeightSum /
// ironcowWeightSumValid / 权重和文本）与应用（applyIroncowWeights）共用该函数
// + 同一容差（服务层 ADVISOR_IRONCOW_WEIGHT_SUM_TOLERANCE = 0.001），保证
// 「红字报错 ⇔ apply 拒绝」一一对应，且与输入框的小数显示口径一致
// （2026-09-05 修复：旧 roundTo(·,2) 口径先取整再校验，0.333/0.334/0.333
// 原始和 1.000 合法却被取整和 0.99 误报红字并静默拒绝；0.351/0.35/0.301
// 红字却实际生效的历史问题由共用口径继续覆盖）。
function normalizeIroncowDraftWeight(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return 0;
  }
  return numeric;
}

// 铁牛权重：四者之和（同一清洗口径的原始和，不再先取整）必须恰为 1（容差
// 复用服务层导出常量，UI 与服务层 normalizeIroncowWeights 天然同判），
// 否则不应用（不 rerank、不持久化），沿用上次合法权重；合法时 change 即
// 应用并随 rerank 持久化。拒绝时 ironcowWeightSumValid 必为 false，红字
// （role="alert"）即拒绝的可见反馈，apply 无需额外提示。
const ironcowWeightSum = computed(
  () =>
    normalizeIroncowDraftWeight(ironcowWeightDraft.efficiency) +
    normalizeIroncowDraftWeight(ironcowWeightDraft.quantity) +
    normalizeIroncowDraftWeight(ironcowWeightDraft.safety) +
    normalizeIroncowDraftWeight(ironcowWeightDraft.xp),
);
const ironcowWeightSumValid = computed(
  () => Math.abs(ironcowWeightSum.value - 1) <= ADVISOR_IRONCOW_WEIGHT_SUM_TOLERANCE,
);
// 三位小数与 0.001 容差同量级，避免非法和（如 1.002）显示为 1.00。
const ironcowWeightSumText = computed(() => ironcowWeightSum.value.toFixed(3));

// 输入阶段即按统一口径清洗（负数按 0 计，空串 Number('')=0 与旧行为同构）：
// 草稿恒为有限非负，回显/权重和/apply 三口径同源。负数输入还需同步钳制 DOM
// 回显——草稿已为 0 时再写 0 不触发响应式更新，Vue 不会回写 :value，输入框
// 会残留 -0.5 而和值按 0 计（2026-09-05 G2 修复：旧实现负数原样入草稿，回显
// 与和显示分裂——0.45/-0.5/0.45 回显自算 0.40 而和值 0.90；0.5/-0.5/0.5
// 规范化和恰为 1 时无红字、apply 后被静默改写为 0）。空串/其他非法值不强写
// DOM：清空场景由草稿变化触发的重渲染翻 0，强写会打断清空后逐键输入小数。
function onIroncowWeightInput(key, event) {
  if (!isIroncowGoal.value) {
    return;
  }
  const rawValue = event.target?.value;
  const numeric = Number(rawValue);
  const cleaned = normalizeIroncowDraftWeight(rawValue);
  ironcowWeightDraft[key] = cleaned;
  if (event.target && Number.isFinite(numeric) && numeric < 0) {
    event.target.value = String(cleaned);
  }
}

function applyIroncowWeights() {
  // 扫描运行中禁止应用权重（输入已禁用，此处兜底拦截，理由同 setPreset）。
  if (isRunning.value) {
    return;
  }
  const efficiency = normalizeIroncowDraftWeight(ironcowWeightDraft.efficiency);
  const quantity = normalizeIroncowDraftWeight(ironcowWeightDraft.quantity);
  const safety = normalizeIroncowDraftWeight(ironcowWeightDraft.safety);
  const xp = normalizeIroncowDraftWeight(ironcowWeightDraft.xp);

  if (Math.abs(efficiency + quantity + safety + xp - 1) > ADVISOR_IRONCOW_WEIGHT_SUM_TOLERANCE) {
    return;
  }

  simulator.rerankAdvisorResults({
    goalPreset: ADVISOR_GOAL_PRESET_IRONCOW,
    ironcowWeights: { efficiency, quantity, safety, xp },
  });
  syncIroncowWeightDraft(simulator.advisor.ironcowWeights);
}

function onIroncowWeightChange() {
  if (isIroncowGoal.value) {
    applyIroncowWeights();
  }
}

// 退出铁牛态时回退到自动切换前的预设（快照随 advisor 配置落盘，刷新后仍可用）：
// 标准态下的 goalPreset 必须回到用户原本选择的口径，否则推荐页会继续用铁牛
// 四维权重、忽略收益口径且没有任何提示。
function restorePresetAfterIroncowMode() {
  if (isIroncowGameMode.value) {
    return;
  }
  const restorePreset = String(simulator.advisor.goalPresetBeforeIroncow || '');
  if (!restorePreset || restorePreset === ADVISOR_GOAL_PRESET_IRONCOW) {
    return;
  }
  // 扫描运行中不切换（与 setPreset 的运行中拦截同口径）：由 isRunning 的
  // watch 在运行结束后补做回退。
  if (isRunning.value) {
    return;
  }
  simulator.advisor.goalPresetBeforeIroncow = '';
  setPreset(restorePreset);
}

// 铁牛全局模式下强制使用铁牛预设：进入本页或运行中切入铁牛时自动切换一次
//（immediate 覆盖「刷新后仍是标准预设」的持久化状态）。setPreset 不自动扫描，
// 只重排已有结果。自动切换在切换前记录原预设，切回标准态时回退（2026-11-26 修复：
// 旧实现只切不回，铁牛预设被写进 localStorage 并残留到标准态；快照改为随 advisor
// 配置落盘，修复刷新后快照丢失、切回标准态无法恢复的回归）。
let ironcowWatchInitialized = false;
watch(
  isIroncowGameMode,
  (value) => {
    const isInitialRun = !ironcowWatchInitialized;
    ironcowWatchInitialized = true;
    if (value) {
      if (simulator.advisor.goalPreset !== ADVISOR_GOAL_PRESET_IRONCOW) {
        simulator.advisor.goalPresetBeforeIroncow = simulator.advisor.goalPreset;
        setPreset(ADVISOR_GOAL_PRESET_IRONCOW);
      } else if (isInitialRun && !simulator.advisor.goalPresetBeforeIroncow) {
        // 旧存档（快照落盘之前的版本）刷新进来时已是铁牛预设且没有快照：原口径
        // 无法还原，按默认 balanced 兜底，避免切回标准态后永久停留在铁牛四维
        // 权重。仅首次执行兜底——运行时切入铁牛模式且用户手选过铁牛预设
        //（标准态下拉同样提供该项），保持其选择不动。
        simulator.advisor.goalPresetBeforeIroncow = ADVISOR_GOAL_PRESET_BALANCED;
      }
      return;
    }
    // 首次挂载（immediate）与「就在本页切回标准态」两条路径共用同一回退逻辑。
    restorePresetAfterIroncowMode();
  },
  { immediate: true },
);

// 铁牛态扫描运行中切回标准态是允许的（App 的模式锁只锁「标准 → 铁牛」），
// 此时 setPreset 会被运行中守卫拦下：等本次运行结束后补做回退。
watch(isRunning, (running) => {
  if (!running) {
    restorePresetAfterIroncowMode();
  }
});

async function runAdvisor() {
  applyStatus.value = '';
  resetAdvisorSort();
  simulator.updateAdvisorFilters({ ...filterDraft });
  await simulator.runAdvisorScan();
  syncFilterDraft(simulator.advisor.filters);
  // 自定义权重草稿不在扫描后回写（watch 首次与切预设路径已覆盖，避免扫描
  // 结束时把用户正在编辑的草稿取整改写）；铁牛草稿保持扫描后同步。
  syncIroncowWeightDraft(simulator.advisor.ironcowWeights);
}

// 顶栏「开始推荐」经 store token 发起：页面负责提交 filterDraft、重置排序后再扫描。
watch(
  () => simulator.advisor.runRequestToken,
  () => {
    void runAdvisor();
  },
);

function applyToHome(row) {
  applyStatus.value = '';
  if (!simulator.applyAdvisorTarget(row)) {
    return;
  }
  applyStatus.value = t('common:advisor.applyStatus', 'Applied to Home. Redirecting...');
  setTimeout(() => {
    router.push('/home');
  }, 180);
}
</script>

<style scoped>
.advisor-cow {
  container-type: inline-size;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
.advisor-cow :deep(button:focus-visible),
.advisor-cow :deep(summary:focus-visible),
.advisor-cow [role='region']:focus {
  outline: 2px solid var(--ring);
  outline-offset: 3px;
}
.iron-settings[open] > summary > svg:last-child {
  transform: rotate(180deg);
}
.iron-settings-grid {
  display: grid;
  align-items: end;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 0.75rem;
  margin-top: 0.75rem;
}
@container (width < 49rem) {
  .iron-settings-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@container (width < 24rem) {
  .iron-settings-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
