<template>
  <div class="space-y-4">
    <div :class="compact ? '' : 'border-b border-border pb-3'">
      <h2 :class="compact ? 'sr-only' : 'font-heading text-lg font-semibold text-primary'">
        {{ t('common:vue.home.workspaceAdvancedTitle', 'Battle Attributes') }}
      </h2>
      <p class="mt-1 text-sm text-muted-foreground">
        {{
          t('common:vue.home.workspaceAdvancedDesc', 'Review the full derived combat attributes for the current build.')
        }}
      </p>
    </div>

    <div v-if="sections.length > 0" :class="compact ? 'space-y-3' : 'space-y-8'">
      <section
        v-for="section in sections"
        :key="section.key"
        :class="compact ? 'surface-panel space-y-2' : 'space-y-3'"
      >
        <header class="flex items-center gap-3 px-1">
          <span
            class="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-primary/20 bg-primary/10 text-primary"
          >
            <component :is="section.icon" class="h-4 w-4" aria-hidden="true" />
          </span>
          <h3 class="font-heading text-[15px] font-semibold text-foreground">{{ section.title }}</h3>
          <span class="h-px min-w-6 flex-1 bg-border" aria-hidden="true"></span>
        </header>
        <div
          :class="
            compact
              ? 'grid gap-x-6 [grid-template-columns:repeat(auto-fill,minmax(min(100%,16rem),1fr))]'
              : 'grid gap-3 md:grid-cols-2 xl:grid-cols-3'
          "
        >
          <article
            v-for="entry in section.rows"
            :key="entry.key"
            :class="[
              compact
                ? 'min-w-0 border-t border-border py-2'
                : 'min-h-[4.75rem] min-w-0 rounded-md border px-4 py-3.5 shadow-sm transition-colors',
              !compact &&
                (entry.hasSources
                  ? 'border-primary/30 bg-primary/5 hover:bg-primary/10'
                  : 'border-border bg-card hover:bg-muted/50'),
            ]"
          >
            <div class="flex min-w-0 items-start justify-between gap-3">
              <p class="min-w-0 break-words text-sm font-medium leading-5 text-foreground/80" :title="entry.label">
                {{ entry.label }}
              </p>
              <p
                :class="compact && entry.hasSources ? 'text-primary' : 'text-foreground'"
                class="max-w-[55%] shrink-0 break-words text-right font-heading text-base font-semibold leading-5 tabular-nums"
              >
                <span
                  v-if="compact && !entry.hasSources && entry.breakdownText"
                  class="mr-1 text-xs font-normal text-muted-foreground"
                >
                  {{ t('common:vue.home.combatStatBaseValue', 'Base') }}
                </span>
                {{ entry.value }}
              </p>
            </div>
            <p
              v-if="entry.breakdownText && (!compact || entry.hasSources)"
              class="mt-1.5 whitespace-normal break-words text-xs leading-5 tabular-nums text-muted-foreground"
              :title="entry.breakdownText"
            >
              <span
                v-for="part in entry.breakdownParts"
                :key="part.key"
                :class="['mr-1.5 last:mr-0', part.kind === 'source' ? 'font-medium text-primary' : '']"
                >{{ part.text }}</span
              >
            </p>
            <div v-else-if="!compact" class="h-4" aria-hidden="true"></div>
          </article>
        </div>
      </section>
    </div>
    <p v-else class="text-sm text-muted-foreground">{{ t('common:multiRound.noData', 'No data') }}</p>
  </div>
</template>

<script setup>
import { useI18nText } from '../../composables/useI18nText.js';

defineProps({ sections: { type: Array, required: true }, compact: Boolean });
const { t } = useI18nText();
</script>
