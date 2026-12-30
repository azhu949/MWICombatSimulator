<template>
  <div
    class="home-import-actions flex min-w-0 flex-wrap items-center gap-2"
    data-home-action-row="import"
    data-tm-import-anchor="simulator-home-actions"
  >
    <button
      type="button"
      :class="primary ? 'button-primary' : 'button-secondary'"
      data-tm-import-reference="import-export"
      @click="$emit('open')"
    >
      {{ t('common:controls.importExport', 'Import/Export') }}
    </button>
  </div>
</template>

<script setup>
import { useI18nText } from '../../composables/useI18nText.js';

defineProps({ primary: Boolean });
defineEmits(['open']);
const { t } = useI18nText();
</script>

<style scoped>
/* The userscript injects its button and feedback into this anchor. */
.home-import-actions :deep(#mwi-tm-import-control) {
  display: contents;
}
.home-import-actions :deep(#mwi-tm-import-status) {
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
}
.home-import-actions :deep(button) {
  flex-shrink: 0;
}
</style>
