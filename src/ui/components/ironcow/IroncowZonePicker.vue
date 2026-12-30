<template>
  <div class="min-w-0">
    <p class="control-label">{{ l(compact ? 'chooseZones' : 'zones') }}</p>
    <IroncowPicker
      chips
      :options="options"
      :selected="draft.zones"
      :label="l('addZone')"
      :disabled="disabled"
      @add="draft.zones.push($event)"
      @remove="draft.zones = draft.zones.filter((key) => key !== $event)"
    />
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { groupZoneHrids, soloZoneHrids } from '../../../shared/gameDataIndex.js';
import { useIroncowText } from '../../composables/useIroncowText.js';
import IroncowPicker from './IroncowPicker.vue';

const props = defineProps({ draft: Object, disabled: Boolean, compact: Boolean });
const { l, getActionName } = useIroncowText();
const options = computed(() =>
  [
    ...(props.draft.scope === 'solo' ? [] : groupZoneHrids),
    ...(props.draft.scope === 'group' ? [] : soloZoneHrids),
  ].map((value) => ({ value, label: getActionName(value) })),
);
</script>
