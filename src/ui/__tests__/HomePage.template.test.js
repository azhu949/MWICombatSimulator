// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { defineComponent } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import HomePage from '../pages/HomePage.vue';
import { initI18n } from '../i18n/i18n.js';
import { useSimulatorStore } from '../../stores/simulatorStore.js';
import { houseRoomDetailIndex } from '../../shared/gameDataIndex.js';
import { combatScrollOptions } from '../../shared/combatScrolls.js';

function readSource(relativePath) {
  return readFileSync(new URL(relativePath, import.meta.url), 'utf8');
}

const sources = {
  page: readSource('../pages/HomePage.vue'),
  levels: readSource('../components/home/HomeLevelsPanel.vue'),
  simulation: readSource('../components/home/HomeSimulationPanel.vue'),
  equipment: readSource('../components/home/HomeEquipmentPanel.vue'),
  loadout: readSource('../components/home/HomeLoadoutPanels.vue'),
  loadoutSelect: readSource('../components/home/HomeLoadoutSelect.vue'),
  combatAttributes: readSource('../components/home/HomeCombatAttributesPanel.vue'),
  guildBuffs: readSource('../components/home/HomeGuildBuffsModal.vue'),
  playerSnapshot: readSource('../components/home/HomePlayerSnapshotModal.vue'),
  combatPreview: readSource('../composables/useHomeCombatPreview.js'),
  workspaceSummary: readSource('../composables/useHomeWorkspaceSummary.js'),
};

function componentCount(source, componentName) {
  return source.match(new RegExp(`<${componentName}\\b`, 'g'))?.length || 0;
}

describe('Home simulation controls', () => {
  it('formats labyrinth and crate options through game-data helpers', () => {
    expect(sources.simulation).toContain('getMonsterName(');
    expect(sources.simulation).toContain('getItemName(');
    expect(sources.simulation).toContain("{ key: 'tea', labelKey: 'teaCrate', fallback: 'Tea Crate' }");
    expect(sources.simulation).toContain("{ key: 'coffee', labelKey: 'coffeeCrate', fallback: 'Coffee Crate' }");
    expect(sources.simulation).toContain("{ key: 'food', labelKey: 'foodCrate', fallback: 'Food Crate' }");
  });

  it('passes complete labyrinth context into combat preview data', () => {
    expect(sources.combatPreview).toContain("mode: 'labyrinth'");
    expect(sources.combatPreview).toContain('labyrinthHrid');
    expect(sources.combatPreview).toContain('LABYRINTH_ROOM_LEVEL_MIN');
    expect(sources.combatPreview).toContain('LABYRINTH_ROOM_LEVEL_DEFAULT');
    expect(sources.combatPreview).toContain('crates: simulator.getActiveLabyrinthCrates()');
  });
});

describe('Home localized panels', () => {
  it('renders per-player guild shrine controls', () => {
    expect(sources.guildBuffs).toContain('common:vue.home.guildBuffs.title');
    expect(sources.guildBuffs).toContain('v-for="option in guildBuffOptions"');
    expect(sources.guildBuffs).toContain('setGuildBuffLevel(option.hrid, $event.target.value)');
    expect(sources.guildBuffs).toContain('formatGuildBuffEffects(option, guildBuffLevel(option.hrid))');
  });

  it('uses triggered final stats and localized source breakdowns', () => {
    expect(sources.combatPreview).toContain('data.value.finalPlayer || data.value.player');
    expect(sources.combatPreview).toContain('buildCombatStatBreakdownParts(breakdown, entry.key');
    expect(sources.combatPreview).toContain("source.sourceType === 'guild_buff'");
    expect(sources.combatPreview).toContain('getGuildShrineName(source.sourceHrid');
    expect(sources.combatAttributes).toContain('v-for="part in entry.breakdownParts"');
  });

  it('groups combat attributes into semantic tactical sections', () => {
    for (const key of ['overview', 'offense', 'defense', 'effects', 'rewards']) {
      expect(sources.combatPreview).toContain(`key: '${key}'`);
    }
    expect(sources.combatAttributes).toContain('v-for="section in sections"');
    expect(sources.combatAttributes).toContain('grid gap-3 md:grid-cols-2 xl:grid-cols-3');
    expect(sources.combatAttributes).toContain('entry.hasSources');
    expect(sources.combatAttributes).toContain("part.kind === 'source'");
    expect(sources.combatAttributes).toContain(':title="entry.breakdownText"');
  });

  it('uses official labels in each responsible panel', () => {
    expect(sources.levels).toContain('getSkillName(`/skills/${skillKey}`');
    expect(sources.equipment).toContain('getEquipmentSlotName(slot, slot)');
    expect(sources.combatPreview).toContain("statName('retaliation', 'Retaliation')");
    expect(sources.simulation).toContain("getOfficialGameText('labyrinthPanel', 'labyrinth', 'Labyrinth')");
    expect(sources.simulation).toContain(
      "getOfficialGameText('shopCategoryNames', '/shop_categories/dungeon', 'Dungeon')",
    );
    expect(sources.guildBuffs).toContain("getOfficialGameText('guildPanel', 'combat', 'Combat')");
    expect(sources.simulation).toContain("getOfficialGameText('mooPass', 'mooPass', 'MooPass')");
    expect(sources.playerSnapshot).toContain("getOfficialGameText('labyrinthPanel', 'labyrinth', 'Labyrinth')");
  });
});

describe('Home workspace tabs', () => {
  it('groups build controls in the base tab and isolates derived attributes', () => {
    for (const value of ['base', 'advanced', 'results']) {
      expect(sources.workspaceSummary).toContain(`value: '${value}'`);
    }
    expect(sources.page).toContain("activeWorkspaceTab === 'base'");
    expect(sources.page).toContain("activeWorkspaceTab === 'advanced'");
    expect(sources.equipment).toContain("getOfficialGameText('equipmentPanel', 'title', 'Equipment')");
    expect(sources.loadout).toContain("t('common:vue.home.foodDrinksTitle', 'Food & Drinks')");
    expect(sources.loadout).toContain("getOfficialGameText('abilitiesPanel', 'title', 'Abilities')");
  });

  it('renders complete results in a full-width results tab', () => {
    expect(sources.page).toContain(
      'v-if="!isIroncowMode && activeWorkspaceTab === \'results\'" ref="homeResultsSection"',
    );
    expect(sources.page).toContain('<AsyncSimulationResultsView v-if="homeHasResults" />');
    // 结果分页与桌面摘要栏在铁牛态不渲染（标准态行为不变）。
    expect(sources.page).toContain('v-if="!isIroncowMode && activeWorkspaceTab !== \'results\'"');
    // 桌面摘要栏在铁牛态整列不渲染，外层网格同步退化为单列（避免右侧留出 340px 空档）。
    expect(sources.page).toContain("activeWorkspaceTab !== 'results' && !isIroncowMode");
  });

  it('lists only combat-capable loadouts in the home loadout dropdown', () => {
    // 生活技能配装与战斗配装同池，而套用配装会整体覆盖装备/食物/饮品/技能/触发器：
    // 下拉必须渲染过滤后的可见配装，且默认选中不依赖运行期不存在的 ordinal。
    expect(sources.loadoutSelect).toContain('data-loadout-controls');
    expect(sources.loadoutSelect).toContain('v-for="loadout in visibleLoadouts"');
    expect(sources.loadoutSelect).toContain("COMBAT_ACTION_TYPE_HRID = '/action_types/combat'");
    expect(sources.loadoutSelect).toContain('pickDefaultLoadoutId');
  });

  it('routes summary and focus links to the results tab', () => {
    expect(sources.page).toContain("requestWorkspaceTabChange('results')");
    expect(sources.page).toContain("homeResultsSection.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })");
    expect(sources.page).toContain('const { focus, ...query } = route.query');
    expect(sources.page).toContain('await openHomeResultsPanel(true)');
  });

  it('surfaces a party aura preview truncation warning when the replay hits its event budget', () => {
    expect(sources.page).toContain('combatPreview.partyAuraPreviewTruncated.value');
    expect(sources.page).toContain('data-party-aura-preview-truncated');
    expect(sources.page).toContain('common:vue.home.partyAuraPreviewTruncated');
    expect(sources.combatPreview).toContain('partyAuraPreviewTruncated: computed(');
  });
});

describe('Home inline triggers', () => {
  it('uses the official ability catalog and connects one inline editor per loadout row', () => {
    expect(sources.loadout).toContain(
      'const options = Number(slotIndex) === 0 ? specialAbilityOptions.value : simulator.options.abilities;',
    );
    expect(componentCount(sources.loadout, 'InlineTriggerEditor')).toBe(3);
    expect(sources.loadout).toContain("triggerController.request('food', slotIndex - 1)");
    expect(sources.loadout).toContain("triggerController.request('drink', slotIndex - 1)");
    expect(sources.loadout).toContain("triggerController.request('ability', slotIndex - 1)");
    expect(sources.loadout).not.toContain('openTriggerEditor');
  });
});

describe('Home enhancement pricing', () => {
  it('shows exact-ask and zero-baseline warnings without manual cost input', () => {
    expect(sources.equipment).toContain('costDraft.targetAskAvailable');
    expect(sources.equipment).toContain('common:vue.home.enhancementAskMissing');
    expect(sources.equipment).toContain('costDraft.baselineSaleZero');
    expect(sources.equipment).toContain('common:vue.home.baselineSaleZero');
    expect(sources.equipment).not.toContain('manualNetUpgradeCost');
    expect(sources.equipment).not.toContain('onEquipmentUpgradeCostChanged');
  });
});

describe('Home equipment options', () => {
  it('takes the base equipment dropdown options from the store-owned caliber', () => {
    expect(sources.equipment).toContain(
      'getEquipmentComboboxOptions(slot, activePlayer.value?.equipment?.[slot]?.itemHrid)',
    );
    // UI 层不得携带标记知识或第二份过滤实现（口径只在 shared/gameDataIndex + store 出品层）。
    expect(sources.equipment).not.toContain('isCombatInert');
    expect(sources.equipment).not.toContain('homeEquipmentOptions');
  });
});

const passthroughStub = defineComponent({
  template: '<div><slot /></div>',
});

const baseModalStub = defineComponent({
  props: {
    open: { type: Boolean, default: false },
    title: { type: String, default: '' },
  },
  template: '<div v-if="open"><h2>{{ title }}</h2><slot /></div>',
});

const routerViewHost = defineComponent({
  template: '<router-view />',
});

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/home', name: 'home', component: HomePage }],
  });
}

function mountHomePage(router) {
  return mount(routerViewHost, {
    global: {
      plugins: [router],
      stubs: {
        BaseModal: baseModalStub,
        DisclosurePanel: passthroughStub,
        HomeSummaryPanel: passthroughStub,
        HomeWorkspaceTabs: passthroughStub,
        HomeLevelsPanel: true,
        HomeEquipmentPanel: true,
        HomeLoadoutPanels: true,
        SearchCombobox: passthroughStub,
        Select: passthroughStub,
        SelectContent: passthroughStub,
        SelectItem: passthroughStub,
        SelectTrigger: passthroughStub,
        Table: passthroughStub,
        TableBody: passthroughStub,
        TableCell: passthroughStub,
        TableHead: passthroughStub,
        TableHeader: passthroughStub,
        TableRow: passthroughStub,
      },
    },
  });
}

describe('HomePage configuration dialogs', () => {
  let router;
  let simulator;

  beforeAll(async () => {
    localStorage.setItem('i18nextLng', 'en');
    await initI18n();
  });

  beforeEach(async () => {
    localStorage.clear();
    setActivePinia(createPinia());
    simulator = useSimulatorStore();
    router = createTestRouter();
    await router.push('/home');
    await router.isReady();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
  });

  describe('combat scrolls', () => {
    async function mountWithScrolls() {
      simulator.activePlayer.combatScrolls = {
        '/items/seal_of_damage': { quantity: 3 },
        '/items/seal_of_wisdom': { quantity: null },
      };
      const wrapper = mountHomePage(router);
      await flushPromises();
      return wrapper;
    }

    it('starts disabled and preserves scroll quantities across toggles and bulk selection', async () => {
      const wrapper = await mountWithScrolls();
      const outerLabel = wrapper
        .findAll('label')
        .find((label) => /Enable Combat Scroll Effects|启用战斗卷轴效果/.test(label.text()));
      expect(outerLabel).toBeTruthy();

      const outerToggle = outerLabel.find('input[type="checkbox"]');
      expect(simulator.simulationSettings.combatScrollsEnabled).toBe(false);
      expect(outerToggle.element.checked).toBe(false);
      await outerToggle.setValue(true);

      expect(simulator.simulationSettings.combatScrollsEnabled).toBe(true);
      expect(simulator.activePlayer.combatScrolls).toEqual({
        '/items/seal_of_damage': { quantity: 3 },
        '/items/seal_of_wisdom': { quantity: null },
      });

      await outerToggle.setValue(false);
      expect(simulator.simulationSettings.combatScrollsEnabled).toBe(false);
      expect(simulator.activePlayer.combatScrolls['/items/seal_of_wisdom']).toEqual({ quantity: null });
      const configureButton = wrapper.findAll('button').find((button) => /Configure|配置/.test(button.text()));
      await configureButton.trigger('click');
      await flushPromises();

      const quantityInput = wrapper.findAll('input[inputmode="numeric"]').find((input) => input.element.value === '3');
      expect(quantityInput).toBeTruthy();
      await quantityInput.setValue('5');

      expect(simulator.simulationSettings.combatScrollsEnabled).toBe(false);
      expect(simulator.activePlayer.combatScrolls['/items/seal_of_damage']).toEqual({ quantity: 5 });

      const selectAllButton = wrapper.findAll('button').find((button) => /Select All|全选/.test(button.text()));
      await selectAllButton.trigger('click');

      expect(Object.keys(simulator.activePlayer.combatScrolls)).toHaveLength(combatScrollOptions.length);
      expect(simulator.activePlayer.combatScrolls['/items/seal_of_damage']).toEqual({ quantity: 5 });
      expect(simulator.simulationSettings.combatScrollsEnabled).toBe(false);

      const clearAllButton = wrapper.findAll('button').find((button) => /Clear All|清空/.test(button.text()));
      await clearAllButton.trigger('click');
      expect(simulator.activePlayer.combatScrolls).toEqual({});
      expect(simulator.simulationSettings.combatScrollsEnabled).toBe(false);
      wrapper.unmount();
    });

    it('keeps invalid quantities as drafts and clears errors on correction or removal', async () => {
      simulator.simulationSettings.combatScrollsEnabled = true;
      const wrapper = await mountWithScrolls();

      const configureButton = wrapper.findAll('button').find((button) => /Configure|配置/.test(button.text()));
      await configureButton.trigger('click');
      await flushPromises();

      const quantityInput = wrapper.findAll('input[inputmode="numeric"]').find((input) => input.element.value === '3');
      expect(quantityInput).toBeTruthy();
      quantityInput.element.value = '0';
      await quantityInput.trigger('input');

      expect(simulator.activePlayer.combatScrolls['/items/seal_of_damage']).toEqual({ quantity: 3 });
      expect(quantityInput.element.value).toBe('0');
      expect(wrapper.text()).toMatch(/Enter a positive whole number|请输入正整数/);
      expect(quantityInput.attributes('aria-invalid')).toBe('true');

      await quantityInput.setValue('-');
      expect(simulator.activePlayer.combatScrolls['/items/seal_of_damage']).toEqual({ quantity: 3 });
      expect(quantityInput.element.value).toBe('-');
      expect(wrapper.text()).toMatch(/Enter a positive whole number|请输入正整数/);

      await quantityInput.setValue('e');
      expect(simulator.activePlayer.combatScrolls['/items/seal_of_damage']).toEqual({ quantity: 3 });
      expect(quantityInput.element.value).toBe('e');

      await quantityInput.setValue('5');
      expect(simulator.activePlayer.combatScrolls['/items/seal_of_damage']).toEqual({ quantity: 5 });
      expect(quantityInput.element.value).toBe('5');
      expect(wrapper.text()).not.toMatch(/Enter a positive whole number|请输入正整数/);

      await quantityInput.setValue('');
      expect(simulator.activePlayer.combatScrolls['/items/seal_of_damage']).toEqual({ quantity: null });
      expect(wrapper.text()).not.toMatch(/Enter a positive whole number|请输入正整数/);

      await quantityInput.setValue('0');
      expect(wrapper.text()).toMatch(/Enter a positive whole number|请输入正整数/);

      const row = quantityInput.element.closest('.rounded-md');
      const checkbox = row?.querySelector('input[type="checkbox"]');
      expect(checkbox?.checked).toBe(true);
      const checkboxWrapper = wrapper.findAll('input[type="checkbox"]').find((input) => input.element === checkbox);
      expect(checkboxWrapper.attributes('aria-label')).toBeTruthy();
      await checkboxWrapper.setValue(false);

      expect(simulator.activePlayer.combatScrolls).not.toHaveProperty('/items/seal_of_damage');
      expect(wrapper.text()).not.toMatch(/Enter a positive whole number|请输入正整数/);
      wrapper.unmount();
    });
  });

  describe('house room upgrade baseline', () => {
    function findUpgradeableRoom() {
      return (
        Object.values(houseRoomDetailIndex).find((room) => {
          const costs = room?.upgradeCostsMap?.['1'];
          return Array.isArray(costs) && costs.length > 0;
        }) ?? null
      );
    }

    function findRoomInput(wrapper, room) {
      const roomLabel = wrapper.findAll('label').find((label) => label.text().includes(room.name));
      expect(roomLabel).toBeTruthy();
      return roomLabel.find('input[type="number"]');
    }

    async function openHouseRoomsModal(wrapper) {
      const button = wrapper.findAll('button').find((candidate) => /House Rooms/.test(candidate.text()));
      expect(button).toBeTruthy();
      await button.trigger('click');
      await flushPromises();
    }

    it('does not normalize sparse advanced state when closed modals mount', async () => {
      const room = findUpgradeableRoom();
      expect(room).toBeTruthy();
      simulator.activePlayer.houseRooms = { [room.hrid]: 2 };
      simulator.activePlayer.guildBuffs = {};
      simulator.activePlayer.achievements = {};
      const beforeMount = JSON.parse(
        JSON.stringify({
          houseRooms: simulator.activePlayer.houseRooms,
          guildBuffs: simulator.activePlayer.guildBuffs,
          achievements: simulator.activePlayer.achievements,
        }),
      );

      const wrapper = mountHomePage(router);
      await flushPromises();

      expect({
        houseRooms: simulator.activePlayer.houseRooms,
        guildBuffs: simulator.activePlayer.guildBuffs,
        achievements: simulator.activePlayer.achievements,
      }).toEqual(beforeMount);
      wrapper.unmount();
    });

    it('keeps independent upgrade baselines when switching players with the modal open', async () => {
      const room = findUpgradeableRoom();
      expect(room).toBeTruthy();
      const playerA = simulator.players[0];
      const playerB = simulator.players.find((player) => String(player.id) !== String(playerA.id));
      expect(playerB).toBeTruthy();
      playerA.houseRooms[room.hrid] = 3;
      playerB.houseRooms[room.hrid] = 2;

      const wrapper = mountHomePage(router);
      await flushPromises();
      await openHouseRoomsModal(wrapper);

      // 玩家 A：基线 Lv3，升到 Lv5 → 摘要显示 Lv 3 → Lv 5
      await findRoomInput(wrapper, room).setValue('5');
      expect(simulator.activePlayer.houseRooms[room.hrid]).toBe(5);
      expect(wrapper.text()).toMatch(/Lv 3 → Lv 5/);

      // 切到玩家 B：摘要立即回到 B 的无变化状态，不再显示 A 的升级
      simulator.setActivePlayer(playerB.id);
      await flushPromises();
      expect(wrapper.text()).not.toMatch(/Lv 3 → Lv 5/);
      expect(wrapper.text()).toMatch(/No room upgrades selected yet|尚未选择/);

      await findRoomInput(wrapper, room).setValue('4');
      expect(simulator.activePlayer.houseRooms[room.hrid]).toBe(4);
      expect(wrapper.text()).toMatch(/Lv 2 → Lv 4/);

      // 切回 A：A 的摘要仍然完整，不受 B 的会话影响
      simulator.setActivePlayer(playerA.id);
      await flushPromises();
      expect(simulator.activePlayer.id).toBe(playerA.id);
      expect(simulator.activePlayer.houseRooms[room.hrid]).toBe(5);
      expect(wrapper.text()).toMatch(/Lv 3 → Lv 5/);
      expect(wrapper.text()).not.toMatch(/Lv 2 → Lv 4/);
      wrapper.unmount();
    });
  });
});
