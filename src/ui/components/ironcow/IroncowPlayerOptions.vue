<template>
  <details class="border-t border-border" :class="supply ? 'supply-player' : 'py-3 last:pb-0'">
    <summary class="cursor-pointer font-semibold">
      <template v-if="supply">
        <span class="min-w-0 wrap-anywhere">{{ player.name }}</span>
        <span class="flex flex-wrap gap-x-5 gap-y-1 text-xs font-normal text-muted-foreground">
          <span v-if="growth">{{ l('growthSupply') }}</span>
          <template v-else>
            <span>{{ l(profile.batch ? 'batch' : 'long') }}</span>
            <span v-if="profile.loadouts.length"
              >{{ l('loadouts') }} {{ profile.loadouts.length }} / {{ player.loadouts.length }}</span
            >
            <span v-else>{{ l('baseline') }}</span>
          </template>
          <span>{{ l('manualSupplies') }} {{ profile.supplies.length }}</span>
        </span>
        <ChevronDown class="size-4 text-muted-foreground" aria-hidden="true" />
      </template>
      <template v-else>
        {{ player.name }}
        <span class="ml-2 text-xs font-normal text-muted-foreground">{{
          growth
            ? l('growthSupply')
            : l(profile.batch ? 'batch' : 'long') + ' · ' + l('loadouts') + ' ' + profile.loadouts.length
        }}</span>
      </template>
    </summary>
    <div class="space-y-4" :class="supply ? 'pb-4 pt-1' : 'mt-4'">
      <div class="grid gap-3" :class="supply ? 'supply-pair' : 'md:grid-cols-2'">
        <div>
          <label v-if="!growth" :class="supply ? 'mb-1 block' : 'control-label'">
            <span :class="supply && 'control-label'">{{ l('source') }}</span>
            <select v-model="profile.batch" class="control-select" :class="!supply && 'mt-1'">
              <option :value="false">{{ l('long') }}</option>
              <option :value="true">{{ l('batch') }}</option>
            </select>
          </label>
          <p class="text-xs leading-5 text-muted-foreground">{{ l(growth ? 'growthStock' : 'supplyHint') }}</p>
          <label v-if="hasSkilling && !growth" class="mt-2 flex items-center gap-2">
            <input v-model="profile.personal" type="checkbox" />{{ l('usePersonal') }}
          </label>
          <div v-if="hasSkilling && (profile.personal || growth)" class="mt-2 space-y-1 pl-4">
            <label v-for="key in ['useTea', 'temporary']" :key="key" class="flex items-center gap-2">
              <input type="checkbox" v-model="profile[key]" /> {{ l(key) }}
            </label>
            <p class="text-xs leading-5 text-muted-foreground">{{ l('teaHint') }}</p>
          </div>
          <p v-if="!growth" class="mt-1 text-xs leading-5 text-muted-foreground">
            {{ l(hasSkilling ? 'timeHint' : 'noSkills') }}
          </p>
          <p v-if="!profile.inventory" class="mt-1 text-xs text-muted-foreground">{{ l('manualStock') }}</p>
          <details v-else class="mt-1 text-xs">
            <summary class="cursor-pointer text-primary">{{ l('importedStock') }} · {{ imported.length }}</summary>
            <div class="mt-1 max-h-40 space-y-1 overflow-y-auto">
              <p v-for="[key, count] in imported" :key="key">{{ name(key) }} × {{ number(count) }}</p>
            </div>
          </details>
        </div>
        <div>
          <p class="control-label">{{ l('supplies') }}</p>
          <IroncowPicker
            :label="l('addStock')"
            :options="materials"
            :selected="profile.supplies.map((s) => s.itemHrid)"
            :disabled="disabled"
            @add="
              profile.supplies.push({
                itemHrid: $event,
                stock: profile.inventory?.[$event] ?? 0,
                seconds: '',
                inclusive: false,
              })
            "
          />
          <p v-if="!growth" class="mt-1 text-xs leading-5 text-muted-foreground">{{ l('manualHint') }}</p>
        </div>
      </div>
      <div
        v-for="(s, i) in profile.supplies"
        :key="s.itemHrid"
        class="flex flex-wrap items-end gap-3"
        :class="supply && 'stock-entry'"
      >
        <span class="mr-auto py-2">{{ name(s.itemHrid) }}</span>
        <label v-if="growth || profile.batch" class="w-24"
          >{{ l('stock')
          }}<input
            type="number"
            min="0"
            v-model.number="s.stock"
            :required="supply"
            :aria-label="name(s.itemHrid) + ' ' + l('stock')"
            class="control-input"
        /></label>
        <label v-if="!growth" class="w-28"
          >{{ l('seconds')
          }}<input
            type="number"
            min="0"
            step="any"
            v-model.number="s.seconds"
            :aria-invalid="supply && s.seconds !== '' && !(s.seconds > 0) ? true : undefined"
            :placeholder="l('auto')"
            class="control-input"
        /></label>
        <label v-if="!growth" class="py-2"
          ><input type="checkbox" v-model="s.inclusive" :disabled="!s.seconds" /> {{ l('inclusive') }}</label
        >
        <button
          type="button"
          class="button-secondary"
          :aria-label="l('remove') + ' ' + name(s.itemHrid)"
          @click="profile.supplies.splice(i, 1)"
        >
          {{ l('remove') }}
        </button>
      </div>
      <details class="border-t border-border pt-3">
        <summary class="cursor-pointer font-medium">
          {{ l('smartSupply') }} · {{ l('ban') }} {{ profile.forbidden.length }}
        </summary>
        <div class="mt-3 grid items-start gap-3" :class="supply ? 'supply-pair' : 'md:grid-cols-2'">
          <div class="space-y-2">
            <label v-for="key in ['autoSupply', 'removeSupply']" :key="key" class="flex items-center gap-2">
              <input type="checkbox" v-model="profile[key]" /> {{ l(key) }}
            </label>
            <p class="text-xs leading-5 text-muted-foreground">{{ l('smartHint') }}</p>
          </div>
          <div>
            <p class="control-label">{{ l('ban') }}</p>
            <IroncowPicker
              chips
              :label="l('addBan')"
              :options="materials"
              :selected="profile.forbidden"
              :disabled="disabled"
              @add="profile.forbidden.push($event)"
              @remove="profile.forbidden = profile.forbidden.filter((key) => key !== $event)"
            />
          </div>
        </div>
      </details>
      <h4 v-if="supply" class="mb-1 border-t border-border pt-3 font-semibold">{{ l('supplySlots') }}</h4>
      <p class="text-xs leading-5 text-muted-foreground" :class="!supply && 'border-t border-border pt-3'">
        {{ growth ? l('growthKit') : l('kitHint') }} {{ l('family') }}
      </p>
      <template v-if="!growth && player.loadouts.length">
        <div>
          <div class="control-label">{{ l('loadouts') }}</div>
          <div class="flex flex-wrap gap-x-4 gap-y-2">
            <label v-for="kit in player.loadouts" :key="kit.id"
              ><input type="checkbox" v-model="profile.loadouts" :value="kit.id" /> {{ kit.name }}</label
            >
          </div>
        </div>
        <div v-if="profile.loadouts.length">
          <div class="control-label">{{ l('gear') }}</div>
          <div class="flex flex-wrap gap-x-4 gap-y-2">
            <label v-for="slot in [...EQUIPMENT_SLOT_KEYS, 'talismans']" :key="slot">
              <input type="checkbox" v-model="profile.gear" :value="slot" />
              {{ slot === 'talismans' ? l(slot) : getEquipmentSlotName(slot) }}
            </label>
          </div>
        </div>
      </template>
      <p v-else-if="!growth" class="text-xs text-muted-foreground">{{ l('noKits') }}</p>
      <div v-if="equipped.length">
        <div class="control-label">{{ l('required') }}</div>
        <div class="flex flex-wrap gap-x-4 gap-y-2">
          <label v-for="key in equipped" :key="key"
            ><input type="checkbox" v-model="profile.required" :value="key" /> {{ name(key) }}</label
          >
        </div>
      </div>
      <div class="grid gap-5" :class="supply ? 'supply-pools' : 'lg:grid-cols-3'">
        <div
          v-for="(options, kind) in pools"
          :key="kind"
          class="min-w-0"
          :class="supply ? 'flex flex-col gap-2' : 'space-y-2'"
        >
          <h4 class="font-semibold">{{ l(kind) }}</h4>
          <div class="control-label">{{ l('unlocked') }}</div>
          <div v-for="(entry, i) in player[kind]" :key="i">
            <label
              ><input type="checkbox" v-model="profile.slots[kind]" :value="i" /> {{ i + 1 }} ·
              {{ describe(kind, entry) }}</label
            >
          </div>
          <label class="block" :class="supply && 'mt-auto border-t border-border pt-2'"
            ><input type="checkbox" v-model="profile.triggers[kind]" /> {{ l('tuneTrigger') }}</label
          >
          <IroncowPicker
            :label="l('addOption') + ' · ' + l(kind)"
            :options="options"
            :selected="profile.pools[kind]"
            :disabled="disabled"
            chips
            @add="profile.pools[kind].push($event)"
            @remove="profile.pools[kind] = profile.pools[kind].filter((key) => key !== $event)"
          />
        </div>
      </div>
      <button type="button" class="button-secondary" @click="emit('reset')">{{ l('reset') }}</button>
    </div>
  </details>
</template>
<script setup>
import { computed } from 'vue';
import { ChevronDown } from '@lucide/vue';
import { EQUIPMENT_SLOT_KEYS } from '../../../shared/gameDataIndex.js';
import { ironcowSupplyItems, ironcowGrowthItems } from '../../../services/ironcowSupply.js';
import { ironcowPools, knownAbilities } from '../../../services/ironcowCandidates.js';
import { useIroncowText } from '../../composables/useIroncowText.js';
import IroncowPicker from './IroncowPicker.vue';
const props = defineProps({
  player: Object,
  profile: Object,
  disabled: Boolean,
  future: Array,
  hasSkilling: Boolean,
  growth: Boolean,
  supply: Boolean,
});
const emit = defineEmits(['reset']);
const { l, name, number, describe, getEquipmentSlotName } = useIroncowText();
const equipped = computed(() => props.player.abilities.map((a) => a.abilityHrid).filter(Boolean));
const option = (value) => ({ value, label: name(value) });
const pools = computed(() => {
  const levels = knownAbilities(props.player);
  return Object.fromEntries(
    Object.entries(ironcowPools).map(([kind, keys]) => [
      kind,
      keys.filter((key) => kind !== 'abilities' || levels[key] || props.future.includes(key)).map(option),
    ]),
  );
});
const materials = computed(() => [...(props.growth ? ironcowGrowthItems() : ironcowSupplyItems())].map(option));
const imported = computed(() => Object.entries(props.profile.inventory ?? {}));
</script>

<style scoped>
.supply-player > summary {
  display: grid;
  grid-template-columns: minmax(8rem, 1fr) auto auto;
  align-items: center;
  gap: 0.375rem 1rem;
  padding-block: 0.875rem;
}
.supply-player[open] > summary > svg {
  transform: rotate(180deg);
}
.supply-player > summary:hover,
.supply-player[open] > summary > span:first-child {
  color: var(--primary);
}
.supply-player label:has(input[type='checkbox']) {
  cursor: pointer;
}
.supply-pair,
.supply-pools {
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1.25rem;
}
.supply-pools {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.supply-pools label {
  display: flex;
  gap: 0.5rem;
  align-items: center;
  overflow-wrap: anywhere;
}
.stock-entry {
  border-radius: var(--radius);
  background: var(--muted);
  padding: 0.75rem;
  font-size: 0.8125rem;
}
@container (width < 48rem) {
  .supply-pools {
    grid-template-columns: minmax(0, 1fr);
  }
}
@container (width < 40rem) {
  .supply-player > summary {
    grid-template-columns: 1fr auto;
  }
  .supply-player > summary > svg {
    grid-area: 1 / 2 / 3;
  }
  .supply-pair {
    grid-template-columns: minmax(0, 1fr);
  }
  .stock-entry > span {
    width: 100%;
    padding-block: 0;
    font-weight: 600;
  }
}
</style>
