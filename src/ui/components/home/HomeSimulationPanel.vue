<template>
  <div class="surface-panel">
    <h2
      :class="
        isIroncowMode ? 'mb-2 font-heading font-semibold' : 'mb-3 font-heading text-lg font-semibold text-primary'
      "
    >
      {{
        isIroncowMode
          ? t('common:vue.home.ironcowPanelTitle', 'Character & Bonuses')
          : t('common:vue.home.simulationTitle', 'Simulation')
      }}
    </h2>

    <div v-if="!isIroncowMode" class="mb-3 grid gap-3 sm:grid-cols-2">
      <label class="block">
        <span class="control-label">{{ t('common:vue.home.mode', 'Mode') }}</span>
        <Select v-model="simulationModeProxy">
          <SelectTrigger />
          <SelectContent>
            <SelectItem value="zone">{{ t('common:vue.home.modeZone', 'Zone') }}</SelectItem>
            <SelectItem value="labyrinth">{{
              getOfficialGameText('labyrinthPanel', 'labyrinth', 'Labyrinth')
            }}</SelectItem>
          </SelectContent>
        </Select>
      </label>
      <label class="block">
        <span class="control-label">{{ t('common:vue.home.runScope', 'Run Scope') }}</span>
        <Select v-model="runScopeProxy">
          <SelectTrigger />
          <SelectContent>
            <SelectItem v-for="scope in simulator.availableRunScopes" :key="scope.value" :value="scope.value">
              {{ t(`common:vue.home.runScopeOptions.${scope.value}`, scope.label) }}
            </SelectItem>
          </SelectContent>
        </Select>
      </label>
    </div>

    <div
      :class="
        isIroncowMode
          ? 'flex flex-wrap items-end gap-x-3 gap-y-2'
          : 'mb-3 rounded-md border border-border bg-muted/50 p-3'
      "
    >
      <label :class="isIroncowMode ? 'min-w-0 flex-1 basis-48 max-w-sm' : 'block'">
        <span class="control-label">{{ t('common:vue.home.profileSelectorLabel', 'Character Profile') }}</span>
        <Select v-model="profileSelectorPlayerId">
          <SelectTrigger :aria-label="t('common:vue.home.profileSelectorLabel', 'Character Profile')" />
          <SelectContent>
            <SelectItem v-for="entry in profilePlayerOptions" :key="entry.id" :value="String(entry.id)">{{
              entry.label
            }}</SelectItem>
          </SelectContent>
        </Select>
      </label>
      <HomeImportActions v-if="isIroncowMode" primary @open="$emit('open-import-export')" />
      <p v-if="isIroncowMode" class="min-w-0 flex-1 basis-56 text-xs leading-5 text-muted-foreground">
        {{
          t(
            'common:vue.home.ironcowProfileHint',
            'Solo imports default to the selected character. Each character has separate levels and equipment.',
          )
        }}
      </p>
      <p v-else class="mt-2 text-xs text-muted-foreground">
        {{
          t(
            'common:vue.home.profileSelectorHint',
            'Baseline simulation requires imported profile data for current player.',
          )
        }}
      </p>
      <p v-if="!isIroncowMode" class="mt-1 text-xs" :class="activeProfileImported ? 'text-success' : 'text-primary'">
        {{
          activeProfileImported
            ? t('common:vue.home.profileStatusImported', 'Imported')
            : t('common:vue.home.profileStatusNotImported', 'Not imported')
        }}
      </p>
      <HomeLoadoutSelect
        :compact="isIroncowMode"
        :block-player-config-replacement="isIroncowMode ? blockPlayerConfigReplacement : undefined"
      />
    </div>

    <div
      v-if="
        !isIroncowMode &&
        simulator.simulationSettings.mode === 'zone' &&
        simulator.simulationSettings.runScope === 'single'
      "
      class="mb-3 grid gap-3 sm:grid-cols-2"
    >
      <label class="block">
        <span class="control-label">{{ t('common:vue.home.combatType', 'Combat Type') }}</span>
        <Select v-model="dungeonToggleProxy">
          <SelectTrigger :aria-label="t('common:vue.home.combatType', 'Combat Type')" />
          <SelectContent>
            <SelectItem value="zone">{{ t('common:vue.home.regularZone', 'Regular Zone') }}</SelectItem>
            <SelectItem value="dungeon">{{
              getOfficialGameText('shopCategoryNames', '/shop_categories/dungeon', 'Dungeon')
            }}</SelectItem>
          </SelectContent>
        </Select>
      </label>
    </div>

    <div
      v-if="
        !isIroncowMode &&
        simulator.simulationSettings.mode === 'zone' &&
        simulator.simulationSettings.runScope === 'single'
      "
      class="mb-3 grid gap-3 sm:grid-cols-2"
    >
      <div class="block">
        <span class="control-label">{{
          simulator.simulationSettings.useDungeon
            ? getOfficialGameText('shopCategoryNames', '/shop_categories/dungeon', 'Dungeon')
            : t('common:vue.home.zone', 'Zone')
        }}</span>
        <SearchCombobox
          v-model="selectedActionHrid"
          :options="currentActionComboboxOptions"
          :placeholder="t('common:vue.home.searchTarget', 'Search target')"
          :aria-label="
            simulator.simulationSettings.useDungeon
              ? getOfficialGameText('shopCategoryNames', '/shop_categories/dungeon', 'Dungeon')
              : t('common:vue.home.zone', 'Zone')
          "
          :empty-label="t('common:vue.common.noResults', 'No results')"
          :open-label="t('common:vue.common.openOptions', 'Open options')"
          :more-results-label="
            t('common:vue.common.refineSearchMoreResults', 'Refine the search to see {count} more results')
          "
          :max-results="60"
        />
      </div>
      <label class="block">
        <span class="control-label">{{
          t('common:vue.home.difficultyMax', 'Difficulty', {
            max: Math.min(5, simulator.currentMaxDifficulty),
          })
        }}</span>
        <Select
          v-model="simulator.simulationSettings.difficultyTier"
          @update:model-value="simulator.normalizeDifficulty()"
        >
          <SelectTrigger />
          <SelectContent>
            <SelectItem
              v-for="option in difficultyTierOptions"
              :key="option.value"
              :value="option.value"
              :disabled="option.disabled"
            >
              {{ option.label }}
            </SelectItem>
          </SelectContent>
        </Select>
      </label>
    </div>

    <div
      v-else-if="
        !isIroncowMode &&
        simulator.simulationSettings.mode === 'labyrinth' &&
        simulator.simulationSettings.runScope === 'single'
      "
      class="mb-3 grid gap-3 sm:grid-cols-2"
    >
      <label class="block">
        <span class="control-label">{{ getOfficialGameText('labyrinthPanel', 'labyrinth', 'Labyrinth') }}</span>
        <Select v-model="simulator.simulationSettings.labyrinthHrid">
          <SelectTrigger :aria-label="getOfficialGameText('labyrinthPanel', 'labyrinth', 'Labyrinth')" />
          <SelectContent>
            <SelectItem v-for="monster in simulator.options.labyrinths" :key="monster.hrid" :value="monster.hrid">
              {{ getMonsterName(monster.hrid, monster.name) }}
            </SelectItem>
          </SelectContent>
        </Select>
      </label>
      <label class="block">
        <span class="control-label">{{ t('common:roomLevel', 'Room Level') }}</span>
        <input
          v-model.number="simulator.simulationSettings.roomLevel"
          class="control-input"
          type="number"
          :min="LABYRINTH_ROOM_LEVEL_MIN"
          :max="LABYRINTH_ROOM_LEVEL_MAX"
        />
      </label>
    </div>

    <p
      v-if="!isIroncowMode && simulator.simulationSettings.runScope !== 'single'"
      class="mb-3 text-xs text-muted-foreground"
    >
      {{
        t(
          'common:vue.home.batchHint',
          'Batch mode will run multiple targets and aggregate results in the Home results section.',
        )
      }}
    </p>

    <div
      v-if="
        !isIroncowMode &&
        simulator.simulationSettings.mode === 'zone' &&
        simulator.simulationSettings.runScope === 'all_group_zones'
      "
      class="mb-3 rounded-md border border-border bg-muted/50 p-3"
    >
      <div class="mb-2 flex items-center justify-between gap-2">
        <p class="control-label mb-0">{{ t('common:simAllZones', 'Sim All Zones') }}</p>
        <label class="status-chip flex items-center gap-2">
          <input :checked="allGroupZonesChecked" type="checkbox" @change="toggleAllGroupZones($event.target.checked)" />
          {{ t('common:selectAllOrNot', 'Select / Deselect All') }}
        </label>
      </div>
      <div class="grid gap-2 sm:grid-cols-2">
        <label
          v-for="zone in simulator.groupZoneOptions"
          :key="zone.hrid"
          class="status-chip flex items-center justify-between gap-2 text-foreground"
        >
          <span>{{ getActionName(zone.hrid, zone.name) }}</span>
          <input
            :checked="selectedGroupZoneSet.has(zone.hrid)"
            type="checkbox"
            @change="simulator.toggleSelectedGroupZoneHrid(zone.hrid, $event.target.checked)"
          />
        </label>
      </div>
    </div>

    <div
      v-if="
        !isIroncowMode &&
        simulator.simulationSettings.mode === 'zone' &&
        simulator.simulationSettings.runScope === 'all_solo_zones'
      "
      class="mb-3 rounded-md border border-border bg-muted/50 p-3"
    >
      <div class="mb-2 flex items-center justify-between gap-2">
        <p class="control-label mb-0">{{ t('common:simAllSolos', 'Sim All Solos') }}</p>
        <label class="status-chip flex items-center gap-2">
          <input :checked="allSoloZonesChecked" type="checkbox" @change="toggleAllSoloZones($event.target.checked)" />
          {{ t('common:selectAllOrNot', 'Select / Deselect All') }}
        </label>
      </div>
      <div class="grid gap-2 sm:grid-cols-2">
        <label
          v-for="zone in simulator.soloZoneOptions"
          :key="zone.hrid"
          class="status-chip flex items-center justify-between gap-2 text-foreground"
        >
          <span>{{ getActionName(zone.hrid, zone.name) }}</span>
          <input
            :checked="selectedSoloZoneSet.has(zone.hrid)"
            type="checkbox"
            @change="simulator.toggleSelectedSoloZoneHrid(zone.hrid, $event.target.checked)"
          />
        </label>
      </div>
    </div>

    <div
      v-if="!isIroncowMode && simulator.simulationSettings.mode === 'labyrinth'"
      class="mb-3 rounded-md border border-border bg-muted/50 p-3"
    >
      <p class="control-label">{{ getOfficialGameText('labyrinthPanel', 'crates', 'Crates') }}</p>
      <div class="grid gap-3 sm:grid-cols-3">
        <label v-for="crateType in labyrinthCrateTypes" :key="crateType.key" class="block">
          <span class="control-label">{{
            getOfficialGameText('labyrinthPanel', crateType.labelKey, crateType.fallback)
          }}</span>
          <Select
            :model-value="labyrinthCrateSelectValue(crateType.key)"
            @update:model-value="setLabyrinthCrateSelection(crateType.key, $event)"
          >
            <SelectTrigger
              :aria-label="getOfficialGameText('labyrinthPanel', crateType.labelKey, crateType.fallback)"
            />
            <SelectContent>
              <SelectItem :value="EMPTY_SELECT_VALUE">{{ t('common:vue.common.none', 'None') }}</SelectItem>
              <SelectItem
                v-for="item in simulator.options.labyrinthCrates[crateType.key]"
                :key="item.hrid"
                :value="item.hrid"
              >
                {{ getItemName(item.hrid, item.name) }}
              </SelectItem>
            </SelectContent>
          </Select>
        </label>
      </div>

      <p class="control-label mt-3">
        {{ t('common:vue.home.labyrinthShopUpgrades.label', 'Labyrinth Shop Upgrades') }}
      </p>
      <div class="grid gap-3 sm:grid-cols-5">
        <label v-for="upgrade in labyrinthShopUpgradeTypes" :key="upgrade.key" class="block">
          <span class="control-label">{{ t(upgrade.labelKey, upgrade.fallback) }}</span>
          <Select
            :model-value="labyrinthUpgradeSelectValue(upgrade.key)"
            @update:model-value="setLabyrinthUpgradeSelection(upgrade.key, $event)"
          >
            <SelectTrigger :aria-label="t(upgrade.labelKey, upgrade.fallback)" />
            <SelectContent>
              <SelectItem v-for="level in LABYRINTH_SHOP_UPGRADE_LEVELS" :key="level" :value="String(level)">
                {{ labyrinthUpgradeLevelLabel(level) }}
              </SelectItem>
            </SelectContent>
          </Select>
        </label>
      </div>
    </div>

    <div
      :class="
        isIroncowMode
          ? 'my-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border pt-3 text-sm'
          : 'mb-3 grid gap-3 sm:grid-cols-2'
      "
    >
      <label v-if="!isIroncowMode" class="block">
        <span class="control-label">{{ t('common:vue.home.simulationHours', 'Simulation Hours') }}</span>
        <input
          v-model.number="simulator.simulationSettings.simulationTimeHours"
          class="control-input"
          type="number"
          min="1"
          max="72"
        />
      </label>
      <label v-if="!isIroncowMode && simulator.simulationSettings.runScope === 'single'" class="block">
        <span class="control-label"
          >{{ t('common:vue.home.simulationRounds', 'Rounds')
          }}<span class="ml-1 text-xs font-normal text-muted-foreground">{{
            t('common:vue.home.simulationRoundsHint', '(Multiple rounds with different seeds for robust statistics.)')
          }}</span></span
        >
        <input
          v-model.number="simulator.simulationSettings.simulationRounds"
          class="control-input"
          type="number"
          min="1"
          max="100"
        />
      </label>
      <div class="flex flex-wrap items-end gap-2">
        <label
          :class="isIroncowMode ? 'bonus-toggle' : 'status-chip min-h-9 flex items-center justify-center gap-2 text-sm'"
        >
          <input
            :checked="combatScrollsEffectsEnabled"
            type="checkbox"
            @change="setCombatScrollsEnabled($event.target.checked)"
          />
          {{ t('common:vue.home.combatScrolls.button', 'Enable Combat Scroll Effects') }}
        </label>
        <button type="button" class="button-secondary" @click="$emit('open-combat-scrolls')">
          {{ t('common:vue.home.combatScrolls.configureButton', 'Configure') }}
        </button>
      </div>
      <template v-if="isIroncowMode">
        <label class="bonus-toggle">
          <input v-model="simulator.simulationSettings.mooPass" type="checkbox" />
          {{ getOfficialGameText('mooPass', 'mooPass', 'MooPass') }}
        </label>
        <div v-for="bonus in communityBonuses" :key="bonus.level" class="flex items-center gap-2">
          <label class="bonus-toggle">
            <input v-model="simulator.simulationSettings[bonus.enabled]" type="checkbox" />
            {{ bonus.label }}
          </label>
          <input
            v-model.number="simulator.simulationSettings[bonus.level]"
            class="control-input w-16! px-2! tabular-nums"
            type="number"
            min="1"
            max="99"
            :aria-label="bonus.levelLabel"
            :title="bonus.levelLabel"
            :disabled="!simulator.simulationSettings[bonus.enabled]"
          />
        </div>
      </template>
    </div>

    <div v-if="!isIroncowMode" class="mb-3 grid gap-3 sm:grid-cols-3">
      <label class="status-chip flex items-center justify-center gap-2 text-sm"
        ><input v-model="simulator.simulationSettings.mooPass" type="checkbox" />{{
          getOfficialGameText('mooPass', 'mooPass', 'MooPass')
        }}</label
      >
      <label class="status-chip flex items-center justify-center gap-2 text-sm"
        ><input v-model="simulator.simulationSettings.comExpEnabled" type="checkbox" />{{
          t('common:vue.home.communityExp', 'Community EXP')
        }}</label
      >
      <label class="status-chip flex items-center justify-center gap-2 text-sm"
        ><input v-model="simulator.simulationSettings.comDropEnabled" type="checkbox" />{{
          t('common:vue.home.communityDrop', 'Community Drop')
        }}</label
      >
    </div>

    <div v-if="!isIroncowMode" class="mb-4 grid gap-3 sm:grid-cols-2">
      <label class="block"
        ><span class="control-label">{{ t('common:vue.home.expLevel', 'EXP Level') }}</span
        ><input
          v-model.number="simulator.simulationSettings.comExp"
          class="control-input"
          type="number"
          min="1"
          max="99"
          :disabled="!simulator.simulationSettings.comExpEnabled"
      /></label>
      <label class="block"
        ><span class="control-label">{{ t('common:vue.home.dropLevel', 'Drop Level') }}</span
        ><input
          v-model.number="simulator.simulationSettings.comDrop"
          class="control-input"
          type="number"
          min="1"
          max="99"
          :disabled="!simulator.simulationSettings.comDropEnabled"
      /></label>
    </div>

    <!-- 市场相关：不可交易物估值与收益税。铁牛态不使用玩家市场，整块隐藏。 -->
    <div v-if="!isIroncowMode" class="mb-3 grid gap-3 sm:grid-cols-2">
      <label class="block">
        <span class="control-label">{{
          t('common:vue.home.nonTradableValuationLabel', 'Non-tradable Valuation (Cowbells/Capes)')
        }}</span>
        <Select v-model="nonTradableValuationProxy" :disabled="pricingControlsDisabled">
          <SelectTrigger
            :aria-label="t('common:vue.home.nonTradableValuationLabel', 'Non-tradable Valuation (Cowbells/Capes)')"
          />
          <SelectContent>
            <SelectItem value="true">{{
              t('common:vue.home.nonTradableValuationOn', 'Enabled (cowbell = bag/10, capes = mirror)')
            }}</SelectItem>
            <SelectItem value="false">{{
              t('common:vue.home.nonTradableValuationOff', 'Disabled (vendor fallback, legacy behavior)')
            }}</SelectItem>
          </SelectContent>
        </Select>
      </label>
      <label class="block">
        <span class="control-label">{{ t('common:vue.home.taxModeLabel', 'Revenue Tax') }}</span>
        <Select v-model="taxModeProxy" :disabled="pricingControlsDisabled">
          <SelectTrigger :aria-label="t('common:vue.home.taxModeLabel', 'Revenue Tax')" />
          <SelectContent>
            <SelectItem value="market">{{ t('common:vue.home.taxModeMarket', 'Tax') }}</SelectItem>
            <SelectItem value="none">{{ t('common:vue.home.taxModeNone', 'No tax') }}</SelectItem>
          </SelectContent>
        </Select>
      </label>
    </div>

    <div class="flex min-w-0 flex-col gap-2" data-home-actions>
      <div v-if="!isIroncowMode" class="flex flex-wrap items-center gap-2" data-home-action-row="simulation">
        <button
          type="button"
          class="button-primary"
          :disabled="simulator.runtime.isRunning"
          @click="simulator.startSimulation()"
        >
          {{ t('common:controls.startSimulation', 'Start Simulation') }}
        </button>
        <button
          type="button"
          class="button-danger"
          :disabled="!simulator.runtime.isRunning"
          @click="simulator.stopSimulation()"
        >
          {{ t('common:controls.stopSimulation', 'Stop') }}
        </button>
      </div>
      <HomeImportActions v-if="!isIroncowMode" @open="$emit('open-import-export')" />
      <div class="flex flex-wrap items-center gap-2" data-home-action-row="configuration">
        <button type="button" class="button-secondary" @click="$emit('open-house-rooms')">
          {{ t('common:vue.home.houseRooms.button', 'House Rooms') }}
        </button>
        <button type="button" class="button-secondary" @click="$emit('open-achievements')">
          {{ getOfficialGameText('achievementsPanel', 'achievements', 'Achievements') }}
        </button>
        <button type="button" class="button-secondary" @click="$emit('open-guild-buffs')">
          {{ t('common:vue.home.guildBuffs.button', 'Guild Shrines') }}
        </button>
        <button type="button" class="button-secondary" @click="$emit('open-experimental')">
          {{ t('common:Experiment.ExperimentalFeatures', 'Experimental Features') }}
        </button>
        <div :class="isIroncowMode ? 'snapshot-actions flex max-w-full flex-wrap gap-1' : 'contents'">
          <button type="button" class="button-secondary" @click="snapshotController.save">
            {{ t('common:settingsPage.savePlayerConfigs', 'Save Player Configs') }}
          </button>
          <button type="button" class="button-secondary" @click="snapshotController.load">
            {{ t('common:settingsPage.loadPlayerConfigs', 'Load Player Configs') }}
          </button>
          <button type="button" class="button-secondary" @click="$emit('open-snapshot-info')">
            {{ t('common:settingsPage.viewPlayerSnapshotInfo', 'View Snapshot Info') }}
          </button>
        </div>
      </div>
    </div>
    <p v-if="snapshotStatusText" class="mt-2 text-xs" :class="snapshotStatusClass">{{ snapshotStatusText }}</p>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, watch } from 'vue';
import { LABYRINTH_ROOM_LEVEL_MAX, LABYRINTH_ROOM_LEVEL_MIN } from '../../../shared/labyrinthConfig.js';
import { GAME_MODE_IRONCOW } from '../../../services/gameMode.js';
import {
  COMBAT_LABYRINTH_SHOP_UPGRADES,
  LABYRINTH_SHOP_UPGRADE_MAX_LEVEL,
} from '../../../shared/labyrinthShopUpgrades.js';
import { useSimulatorStore } from '../../../stores/simulatorStore.js';
import { useGameDataText } from '../../composables/useGameDataText.js';
import { useI18nText } from '../../composables/useI18nText.js';
import { formatAssetScoreLabel } from '../../../services/assetScorePresentation.js';
import { normalizeTaxMode } from '../../../services/marketPriceService.js';
import HomeImportActions from './HomeImportActions.vue';
import HomeLoadoutSelect from './HomeLoadoutSelect.vue';
import { SearchCombobox } from '../ui/combobox/index.js';
import { Select, SelectContent, SelectItem, SelectTrigger } from '../ui/select/index.js';

const props = defineProps({
  blockPlayerConfigReplacement: Function,
  snapshotController: { type: Object, required: true },
});
defineEmits([
  'open-combat-scrolls',
  'open-import-export',
  'open-house-rooms',
  'open-achievements',
  'open-guild-buffs',
  'open-experimental',
  'open-snapshot-info',
]);

const simulator = useSimulatorStore();
const { t } = useI18nText();
// 铁牛模式：不跑模拟、不使用玩家市场。面板保留角色档案、配装选择、加成开关
// （战斗卷轴 / MooPass / 社区经验与掉落）与加成来源入口（房屋、成就、公会 shrine），
// 只隐藏模拟参数、市场估值与开始/停止按钮。
const isIroncowMode = computed(() => simulator.gameMode === GAME_MODE_IRONCOW);
const communityBonuses = computed(() => [
  {
    enabled: 'comExpEnabled',
    level: 'comExp',
    label: t('common:vue.home.communityExp', 'Community EXP'),
    levelLabel: t('common:vue.home.expLevel', 'EXP Level'),
  },
  {
    enabled: 'comDropEnabled',
    level: 'comDrop',
    label: t('common:vue.home.communityDrop', 'Community Drop'),
    levelLabel: t('common:vue.home.dropLevel', 'Drop Level'),
  },
]);
const { getActionName, getItemName, getMonsterName, getOfficialGameText } = useGameDataText();
const EMPTY_SELECT_VALUE = '__none__';
const SIMULATION_UI_PERSIST_DELAY_MS = 250;
const labyrinthCrateTypes = [
  { key: 'coffee', labelKey: 'coffeeCrate', fallback: 'Coffee Crate' },
  { key: 'food', labelKey: 'foodCrate', fallback: 'Food Crate' },
  { key: 'tea', labelKey: 'teaCrate', fallback: 'Tea Crate' },
];
// 迷宫商店升级 buff（仅迷宫内生效，每级 +1%，最高 12 级）：下拉框 0（无）..12。
const LABYRINTH_SHOP_UPGRADE_LEVELS = Array.from({ length: LABYRINTH_SHOP_UPGRADE_MAX_LEVEL + 1 }, (_, level) => level);
const LABYRINTH_SHOP_UPGRADE_FALLBACKS = {
  damage: 'Damage',
  attack_speed: 'Attack Speed',
  cast_speed: 'Cast Speed',
  critical_rate: 'Critical Rate',
  experience: 'Experience',
};
const labyrinthShopUpgradeTypes = COMBAT_LABYRINTH_SHOP_UPGRADES.map((upgrade) => ({
  key: upgrade.key,
  labelKey: `common:vue.home.labyrinthShopUpgrades.${upgrade.key}`,
  fallback: LABYRINTH_SHOP_UPGRADE_FALLBACKS[upgrade.key] || upgrade.key,
}));
const snapshotStatusText = props.snapshotController.statusText;
const snapshotStatusClass = props.snapshotController.statusClass;
const combatScrollsEffectsEnabled = computed(() => Boolean(simulator.simulationSettings.combatScrollsEnabled));
const simulationModeProxy = computed({
  get: () => simulator.simulationSettings.mode,
  set: (value) => simulator.setSimulationMode(value),
});
const runScopeProxy = computed({
  get: () => simulator.simulationSettings.runScope,
  set: (value) => simulator.setRunScope(value),
});
const dungeonToggleProxy = computed({
  get: () => (simulator.simulationSettings.useDungeon ? 'dungeon' : 'zone'),
  set(value) {
    simulator.simulationSettings.useDungeon = value === 'dungeon';
    simulator.normalizeDifficulty();
  },
});
const selectedActionHrid = computed({
  get: () =>
    simulator.simulationSettings.useDungeon
      ? simulator.simulationSettings.dungeonHrid
      : simulator.simulationSettings.zoneHrid,
  set(value) {
    if (simulator.simulationSettings.useDungeon) {
      simulator.simulationSettings.dungeonHrid = value;
    } else {
      simulator.simulationSettings.zoneHrid = value;
    }
    simulator.normalizeDifficulty();
  },
});
const currentActionComboboxOptions = computed(() =>
  simulator.currentActionOptions.map((action) => ({
    value: action.hrid,
    label: getActionName(action.hrid, action.name),
  })),
);
const difficultyTierOptions = computed(() => {
  const maxDifficulty = Math.min(5, Number(simulator.currentMaxDifficulty || 0));
  return [0, 1, 2, 3, 4, 5].map((tier) => ({ value: tier, label: `T${tier}`, disabled: tier > maxDifficulty }));
});
const selectedGroupZoneSet = computed(() => new Set(simulator.simulationSettings.selectedGroupZoneHrids || []));
const selectedSoloZoneSet = computed(() => new Set(simulator.simulationSettings.selectedSoloZoneHrids || []));
const allGroupZonesChecked = computed(
  () =>
    simulator.groupZoneOptions.length > 0 &&
    simulator.groupZoneOptions.every((zone) => selectedGroupZoneSet.value.has(zone.hrid)),
);
const allSoloZonesChecked = computed(
  () =>
    simulator.soloZoneOptions.length > 0 &&
    simulator.soloZoneOptions.every((zone) => selectedSoloZoneSet.value.has(zone.hrid)),
);
const profilePlayerOptions = computed(() =>
  simulator.players.map((player) => {
    const imported = simulator.queue?.importedProfileByPlayer?.[player.id] === true;
    const importedText = imported
      ? t('common:vue.home.profileStatusImported', 'Imported')
      : t('common:vue.home.profileStatusNotImported', 'Not imported');
    // 资产分后缀（9,534）：仅有快照时显示，与「已导入」标记并存。
    const assetScoreText = player.assetScore ? ` · ${formatAssetScoreLabel(player.assetScore)}` : '';
    return { id: player.id, label: `${player.name || `Player ${player.id}`}${assetScoreText} (${importedText})` };
  }),
);
const profileSelectorPlayerId = computed({
  get: () => simulator.activePlayerId,
  set: (value) => simulator.setActivePlayer(String(value || '1')),
});
const activeProfileImported = computed(
  () => simulator.queue?.importedProfileByPlayer?.[simulator.activePlayerId] === true,
);

// 定价新控件运行中禁用（G1 修复确立的联合判定，2026-09-04 自设置页迁入）：
// 行情加载 / 手动模拟 / 任一队列运行 / advisor 扫描任一占用中即封死不可交易
// 估值与计税两个 Select（store 层 setNonTradableValuation/setTaxMode 另有同式
// 兜底守卫，双层禁用）。advisor 口径 isRunning || scanInFlight：后者覆盖首扫
// 动态导入窗口与停止后 worker 收尾期——与 AdvisorPage/updateAdvisorFilters/
// store 守卫同口径，防止「页面放行、store 拒绝」的分裂。
const pricingControlsDisabled = computed(
  () =>
    simulator.pricing.isLoading ||
    simulator.runtime.isRunning ||
    simulator.isAnyQueueRunning ||
    simulator.advisor.runtime?.isRunning === true ||
    simulator.advisor.runtime?.scanInFlight === true,
);

// 不可交易物估值开关：Select 的 value 域是字符串，proxy 层做
// 'true'/'false' ⇄ 布尔转换。
const nonTradableValuationProxy = computed({
  get() {
    return simulator.pricing.nonTradableValuation === true ? 'true' : 'false';
  },
  set(value) {
    simulator.setNonTradableValuation(value === 'true');
  },
});

// 计税模式（两档：'market' 计税 / 'none' 不计税）：get 经 normalizeTaxMode 兜底
//（存量 'all' 等异常持久化值直接显示回退档 'market'），set 走 store action
//（内部再归一并落盘）。
const taxModeProxy = computed({
  get() {
    return normalizeTaxMode(simulator.pricing.taxMode);
  },
  set(mode) {
    simulator.setTaxMode(mode);
  },
});

function labyrinthCrateSelectValue(crateType) {
  return String(simulator.simulationSettings.labyrinthCrates?.[crateType] || EMPTY_SELECT_VALUE);
}

function setLabyrinthCrateSelection(crateType, value) {
  simulator.setLabyrinthCrate(crateType, value === EMPTY_SELECT_VALUE ? '' : String(value || ''));
}

function labyrinthUpgradeSelectValue(upgradeKey) {
  const level = Math.floor(Number(simulator.simulationSettings.labyrinthUpgrades?.[upgradeKey] || 0));
  return String(Number.isFinite(level) && level > 0 ? level : 0);
}

function setLabyrinthUpgradeSelection(upgradeKey, value) {
  simulator.setLabyrinthUpgrade(upgradeKey, Number(value) || 0);
}

function labyrinthUpgradeLevelLabel(level) {
  return level === 0 ? t('common:vue.common.none', 'None') : `+${level}%`;
}

function toggleAllGroupZones(checked) {
  simulator.setSelectedGroupZoneHrids(checked ? simulator.groupZoneOptions.map((zone) => zone.hrid) : []);
}

function toggleAllSoloZones(checked) {
  simulator.setSelectedSoloZoneHrids(checked ? simulator.soloZoneOptions.map((zone) => zone.hrid) : []);
}

function setCombatScrollsEnabled(enabled) {
  simulator.simulationSettings.combatScrollsEnabled = Boolean(enabled);
}

function simulationUiSettingsKey(
  values = [
    simulator.simulationSettings.mooPass,
    simulator.simulationSettings.comExpEnabled,
    simulator.simulationSettings.comExp,
    simulator.simulationSettings.comDropEnabled,
    simulator.simulationSettings.comDrop,
    simulator.simulationSettings.combatScrollsEnabled,
    simulator.simulationSettings.simulationRounds,
  ],
) {
  return JSON.stringify(values);
}

let simulationUiPersistTimer = null;
let persistedSimulationUiSettingsKey = simulationUiSettingsKey();

function persistSimulationUiSettingsNow() {
  if (simulationUiPersistTimer !== null) {
    clearTimeout(simulationUiPersistTimer);
    simulationUiPersistTimer = null;
  }
  simulator.persistSimulationUiSettings();
  persistedSimulationUiSettingsKey = simulationUiSettingsKey();
}

function scheduleSimulationUiSettingsPersist(values) {
  if (simulationUiPersistTimer !== null) {
    clearTimeout(simulationUiPersistTimer);
    simulationUiPersistTimer = null;
  }
  if (simulationUiSettingsKey(values) === persistedSimulationUiSettingsKey) {
    return;
  }
  simulationUiPersistTimer = setTimeout(persistSimulationUiSettingsNow, SIMULATION_UI_PERSIST_DELAY_MS);
}

watch(
  () => [
    simulator.simulationSettings.mooPass,
    simulator.simulationSettings.comExpEnabled,
    simulator.simulationSettings.comExp,
    simulator.simulationSettings.comDropEnabled,
    simulator.simulationSettings.comDrop,
    simulator.simulationSettings.combatScrollsEnabled,
    simulator.simulationSettings.simulationRounds,
  ],
  scheduleSimulationUiSettingsPersist,
);

onBeforeUnmount(() => {
  if (simulationUiPersistTimer !== null) {
    persistSimulationUiSettingsNow();
  }
});
</script>

<style scoped>
.bonus-toggle {
  display: flex;
  min-height: 2.25rem;
  align-items: center;
  gap: 0.5rem;
  cursor: pointer;
}
.snapshot-actions button {
  padding-inline: 0.5rem;
  border-color: transparent;
  background: transparent;
  font-size: 0.8125rem;
}
@container (width >= 62rem) {
  .snapshot-actions {
    margin-left: auto;
  }
}
@container (width < 38rem) {
  .snapshot-actions {
    width: 100%;
    border-top: 1px solid var(--border);
    padding-top: 0.25rem;
  }
}
</style>
