<template>
  <div class="space-y-4">
    <header class="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
      <div class="min-w-0 flex-1 basis-80">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 class="flex items-center gap-2 font-heading text-xl font-semibold">
            <component :is="goalIcons[goal]" class="size-5 text-primary" aria-hidden="true" />
            {{ l(goal) }}
          </h2>
          <slot name="coverage" />
        </div>
        <p class="mt-1 text-xs leading-5 text-muted-foreground">
          {{ l(goal + 'Purpose') }}
        </p>
      </div>
      <div class="optimizer-actions flex flex-wrap items-center gap-2">
        <button
          type="button"
          class="button-secondary"
          :aria-expanded="planOpen"
          aria-controls="ironcow-local-plan"
          @click="planOpen = !planOpen"
        >
          <FolderOpen class="size-4" aria-hidden="true" />{{ l('localPlan') }}
          <ChevronDown class="size-4" :class="planOpen && 'rotate-180'" aria-hidden="true" />
        </button>
        <slot name="action" />
      </div>
    </header>
    <div v-show="planOpen" id="ironcow-local-plan" class="surface-panel">
      <strong>{{ l(saved ? 'planAvailable' : 'noPlan') }}</strong>
      <slot name="plan" />
    </div>
    <slot name="status" />
    <slot />
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { BookOpen, ChartNoAxesColumnIncreasing, ChevronDown, FolderOpen, Package, Route, Utensils } from '@lucide/vue';
import { useIroncowText } from '../../composables/useIroncowText.js';

defineProps({ goal: String, saved: Boolean });
const { l } = useIroncowText();
const goalIcons = { supply: Utensils, items: Package, xp: ChartNoAxesColumnIncreasing, books: BookOpen, growth: Route };
const planOpen = ref(false);
</script>

<style scoped>
@container (width < 27rem) {
  .optimizer-actions {
    display: grid;
    width: 100%;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .optimizer-actions :deep(button) {
    padding-inline: 0.375rem;
  }
  .optimizer-actions :deep(.button-primary),
  .optimizer-actions :deep(.button-danger) {
    grid-column: 1 / -1;
  }
}
</style>
