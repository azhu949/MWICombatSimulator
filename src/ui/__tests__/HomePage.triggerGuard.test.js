// @vitest-environment jsdom

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { defineComponent, isReadonly, watch } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { initI18n } from '../i18n/i18n.js';
import HomeImportExportModal from '../components/home/HomeImportExportModal.vue';
import HomePage from '../pages/HomePage.vue';
import { useHomePlayerSnapshots } from '../composables/useHomePlayerSnapshots.js';
import { useHomeTriggerEditor } from '../composables/useHomeTriggerEditor.js';
import { useSimulatorStore } from '../../stores/simulatorStore.js';

let controller;
let snapshots;
let homePageTriggerController;

const Harness = defineComponent({
  setup() {
    controller = useHomeTriggerEditor();
    snapshots = useHomePlayerSnapshots(controller.blockPlayerConfigReplacement);
    return () => null;
  },
});

const HomeLoadoutPanelsStub = defineComponent({
  props: {
    triggerController: { type: Object, required: true },
  },
  setup(props) {
    homePageTriggerController = props.triggerController;
    return () => null;
  },
});

const RouterViewHost = defineComponent({
  template: '<router-view />',
});

beforeAll(async () => {
  localStorage.setItem('i18nextLng', 'en');
  await initI18n();
});

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
  controller = null;
  snapshots = null;
  homePageTriggerController = null;
});

function mountHarness() {
  return mount(Harness);
}

function markDirty(target = controller, index = 0) {
  const simulator = useSimulatorStore();
  const foodHrid = String(simulator.options.food[0]?.hrid || '');
  if (!foodHrid) {
    throw new Error('A food option is required to create a trigger draft.');
  }
  simulator.activePlayer.food[index] = foodHrid;
  target.request('food', index);
  target.updateDraft([{ type: 'always' }]);
  target.updateDirty('food', index, true);
}

function mountModal(blockPlayerConfigReplacement = () => false) {
  return mount(HomeImportExportModal, {
    props: { open: true, blockPlayerConfigReplacement },
    global: {
      stubs: {
        BaseModal: { props: ['open'], template: '<div v-if="open"><slot /></div>' },
        Select: { template: '<div><slot /></div>' },
        SelectContent: { template: '<div><slot /></div>' },
        SelectItem: { template: '<div><slot /></div>' },
        SelectTrigger: true,
      },
    },
  });
}

async function runSoloImport(wrapper, importResult) {
  const simulator = useSimulatorStore();
  vi.spyOn(simulator, 'importSoloConfig').mockReturnValue(importResult);
  await wrapper.findAll('textarea')[1].setValue('{}');
  await wrapper
    .findAll('button')
    .find((button) => button.text() === 'Import To Player')
    .trigger('click');
}

async function runGroupImport(wrapper, importResult) {
  const simulator = useSimulatorStore();
  vi.spyOn(simulator, 'importGroupConfig').mockReturnValue(importResult);
  await wrapper.findAll('textarea')[0].setValue('{}');
  await wrapper
    .findAll('button')
    .find((button) => button.text() === 'Import Group')
    .trigger('click');
}

async function mountHomePage() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/home', name: 'home', component: HomePage }],
  });
  await router.push('/home');
  await router.isReady();
  return mount(RouterViewHost, {
    global: {
      plugins: [router],
      stubs: {
        HomeWorkspaceTabs: true,
        HomeSummaryPanel: true,
        HomeLevelsPanel: true,
        HomeSimulationPanel: true,
        HomeEquipmentPanel: true,
        HomeLoadoutPanels: HomeLoadoutPanelsStub,
        HomeCombatAttributesPanel: true,
        HomeHouseRoomsModal: true,
        HomeGuildBuffsModal: true,
        HomeCombatScrollsModal: true,
        HomeAchievementsModal: true,
        HomeImportExportModal: true,
        HomeExperimentalModal: true,
        HomePlayerSnapshotModal: true,
      },
    },
  });
}

function dispatchTampermonkeyImport(requestId, importTarget = 'player') {
  window.dispatchEvent(
    new MessageEvent('message', {
      source: window,
      origin: window.location.origin,
      data: {
        channel: 'mwi-tm-bridge',
        type: 'mwi-tm-import',
        importTarget,
        requestId,
        payload: { imported: true },
      },
    }),
  );
}

describe('Home trigger replacement guard', () => {
  it('restores the draft owner after single and rapid consecutive player switches', async () => {
    const wrapper = mountHarness();
    const simulator = useSimulatorStore();
    const firstPlayerId = simulator.activePlayerId;
    const otherPlayerIds = simulator.players
      .filter((player) => String(player.id) !== String(firstPlayerId))
      .map((player) => player.id);
    markDirty();

    function expectSwitchBlocked() {
      expect(String(simulator.activePlayerId)).toBe(String(firstPlayerId));
      expect(controller.isActive('food', 0)).toBe(true);
      expect(controller.canLeave()).toBe(false);
      expect(controller.blockedMessage.value).toContain('Save or cancel');
    }

    simulator.setActivePlayer(otherPlayerIds[0]);
    await flushPromises();
    expectSwitchBlocked();

    // 同一同步栈内连续两次切换（批处理路径）：最终仍回滚到原 player 且草稿保留。
    simulator.setActivePlayer(otherPlayerIds[0]);
    simulator.setActivePlayer(otherPlayerIds[1]);
    await flushPromises();
    expectSwitchBlocked();

    // 回显完成后再次切换（用户快速连点路径）：守卫依旧生效。
    simulator.setActivePlayer(otherPlayerIds[0]);
    await flushPromises();
    expectSwitchBlocked();
    wrapper.unmount();
  });

  it('restores the draft owner when another process changes the rollback transition', async () => {
    const wrapper = mountHarness();
    const simulator = useSimulatorStore();
    const draftPlayerId = String(simulator.activePlayerId);
    const otherPlayerIds = simulator.players
      .map((player) => String(player.id))
      .filter((playerId) => playerId !== draftPlayerId);
    const attemptedPlayerId = otherPlayerIds[0];
    const interferingPlayerId = otherPlayerIds[1];
    markDirty();

    let shouldInterfere = true;
    const stopInterferingProcess = watch(
      () => simulator.activePlayerId,
      (nextPlayerId, previousPlayerId) => {
        if (
          shouldInterfere &&
          String(nextPlayerId) === draftPlayerId &&
          String(previousPlayerId) === attemptedPlayerId
        ) {
          shouldInterfere = false;
          simulator.setActivePlayer(interferingPlayerId);
        }
      },
      { flush: 'sync' },
    );

    simulator.setActivePlayer(attemptedPlayerId);
    await flushPromises();

    expect(String(simulator.activePlayerId)).toBe(draftPlayerId);
    expect(controller.isActive('food', 0)).toBe(true);
    expect(controller.canLeave()).toBe(false);
    stopInterferingProcess();
    wrapper.unmount();
  });

  it('ignores inactive updates, blocks navigation when dirty and resets the editor on cancel', () => {
    const wrapper = mountHarness();

    controller.updateDraft([{ type: 'always' }]);

    expect(controller).not.toHaveProperty('state');
    expect(controller.activeDraft.value).toEqual([]);
    expect(isReadonly(controller.activeDraft.value)).toBe(true);
    expect(controller.canLeave()).toBe(true);

    markDirty(controller, 1);
    expect(controller.canLeave()).toBe(false);
    controller.blockPlayerConfigReplacement();

    expect(controller.isActive('food', 1)).toBe(true);
    expect(controller.activeDraft.value).toEqual([{ type: 'always' }]);
    expect(controller.blockedMessage.value).toContain('Save or cancel');

    controller.cancel();

    expect(controller.isActive('food', 1)).toBe(false);
    expect(controller.activeDraft.value).toEqual([]);
    expect(controller.blockedMessage.value).toBe('');
    expect(controller.canLeave()).toBe(true);
    wrapper.unmount();
  });

  it('blocks snapshot restore until the dirty trigger draft is cancelled', async () => {
    const wrapper = mountHarness();
    const simulator = useSimulatorStore();
    const loadSnapshot = vi.spyOn(simulator, 'loadPlayerDataSnapshot').mockReturnValue({
      ok: true,
      savedAt: 0,
      messageKey: 'common:settingsPage.playerLoadSuccess',
    });
    markDirty();

    await snapshots.load();

    expect(loadSnapshot).not.toHaveBeenCalled();
    expect(snapshots.status.value.tone).toBe('warning');
    expect(controller.blockedMessage.value).toContain('Save or cancel');

    controller.cancel();
    await snapshots.load();

    expect(loadSnapshot).toHaveBeenCalledOnce();
    expect(snapshots.status.value.tone).toBe('success');
    expect(snapshots.statusText.value).toContain('Player configs restored');
    wrapper.unmount();
  });

  it('shows a readable fallback when the snapshot store returns an unknown message key', async () => {
    const wrapper = mountHarness();
    const simulator = useSimulatorStore();
    vi.spyOn(simulator, 'savePlayerDataSnapshot').mockReturnValue({
      ok: false,
      messageKey: 'common:settingsPage.missingSnapshotMessage',
    });

    await snapshots.save();

    expect(snapshots.statusText.value).toBe('Player config operation failed.');
    expect(snapshots.statusText.value).not.toContain('missingSnapshotMessage');
    wrapper.unmount();
  });

  const importCases = [
    {
      kind: 'group',
      buttonLabel: 'Import Group',
      textareaIndex: 0,
      importMethod: 'importGroupConfig',
      successText: 'Group import success',
    },
    {
      kind: 'solo',
      buttonLabel: 'Import To Player',
      textareaIndex: 1,
      importMethod: 'importSoloConfig',
      successText: 'Solo import success',
    },
  ];

  it.each(importCases)(
    'blocks $kind import while dirty and imports the payload when the guard clears',
    async ({ buttonLabel, textareaIndex, importMethod, successText }) => {
      const payload = '{"payload":true}';
      const blockPlayerConfigReplacement = vi.fn(() => false).mockReturnValueOnce(true);
      const wrapper = mountModal(blockPlayerConfigReplacement);
      const simulator = useSimulatorStore();
      const importSpy = vi.spyOn(simulator, importMethod).mockReturnValue({ detectedFormat: 'modern' });
      const importButton = wrapper.findAll('button').find((button) => button.text() === buttonLabel);

      await importButton.trigger('click');
      expect(blockPlayerConfigReplacement).toHaveBeenCalledOnce();
      expect(importSpy).not.toHaveBeenCalled();
      expect(wrapper.text()).toContain('Save or cancel');

      await wrapper.findAll('textarea')[textareaIndex].setValue(payload);
      await importButton.trigger('click');
      expect(blockPlayerConfigReplacement).toHaveBeenCalledTimes(2);
      expect(importSpy).toHaveBeenCalledOnce();
      if (importMethod === 'importSoloConfig') {
        expect(importSpy).toHaveBeenCalledWith(payload, String(simulator.activePlayerId));
      } else {
        expect(importSpy).toHaveBeenCalledWith(payload);
      }
      expect(wrapper.text()).toContain(successText);

      if (importMethod === 'importGroupConfig') {
        importSpy.mockImplementationOnce(() => {
          throw new Error('boom');
        });
        await wrapper.findAll('textarea')[textareaIndex].setValue('{}');
        await importButton.trigger('click');
        expect(wrapper.text()).toContain('Group import failed');
      }
      wrapper.unmount();
    },
  );

  const exportCases = [
    {
      kind: 'group',
      buttonLabel: 'Export Group',
      textareaIndex: 0,
      exportMethod: 'exportGroupConfig',
      exportedText: '{"kind":"group"}',
    },
    {
      kind: 'solo',
      buttonLabel: 'Export Solo',
      textareaIndex: 1,
      exportMethod: 'exportSoloConfig',
      exportedText: '{"kind":"solo"}',
    },
  ];

  it.each(exportCases)(
    'writes the $kind export, warns on a stale score and preserves the draft on failure',
    async ({ buttonLabel, textareaIndex, exportMethod, exportedText }) => {
      const wrapper = mountModal(vi.fn(() => false));
      const simulator = useSimulatorStore();
      const exportSpy = vi.spyOn(simulator, exportMethod).mockReturnValue(exportedText);

      const exportButton = wrapper.findAll('button').find((button) => button.text() === buttonLabel);
      await exportButton.trigger('click');

      if (exportMethod === 'exportSoloConfig') {
        expect(exportSpy).toHaveBeenCalledWith(String(simulator.activePlayerId));
      } else {
        expect(exportSpy).toHaveBeenCalledOnce();
      }
      expect(wrapper.findAll('textarea')[textareaIndex].element.value).toBe(exportedText);
      expect(wrapper.text()).toMatch(/exported in modern format/i);

      // 刷新失败只改变提示，再次导出仍应覆盖输入框。
      await wrapper.findAll('textarea')[textareaIndex].setValue('');
      simulator.runtime.assetScoreRefreshFailedOnExport = true;
      await exportButton.trigger('click');
      expect(exportSpy).toHaveBeenCalledTimes(2);
      expect(wrapper.findAll('textarea')[textareaIndex].element.value).toBe(exportedText);
      expect(wrapper.text()).toContain('Gear Score snapshot was not refreshed');

      const existingText = '{"existing":true}';
      exportSpy.mockRejectedValueOnce(new Error('chunk load failed'));
      await wrapper.findAll('textarea')[textareaIndex].setValue(existingText);
      await exportButton.trigger('click');
      expect(wrapper.text()).toContain('export failed: chunk load failed');
      expect(wrapper.findAll('textarea')[textareaIndex].element.value).toBe(existingText);
      wrapper.unmount();
    },
  );

  it('ignores unrelated Tampermonkey imports and accepts player imports only after cancellation', async () => {
    const wrapper = await mountHomePage();
    const simulator = useSimulatorStore();
    const importSpy = vi.spyOn(simulator, 'importSoloConfig').mockReturnValue({ detectedFormat: 'main-site' });
    const postMessageSpy = vi.spyOn(window, 'postMessage').mockImplementation(() => {});
    try {
      dispatchTampermonkeyImport('enhancement-request', 'enhancement');
      await flushPromises();
      expect(importSpy).not.toHaveBeenCalled();
      expect(postMessageSpy).not.toHaveBeenCalled();

      markDirty(homePageTriggerController);
      dispatchTampermonkeyImport('dirty-request');
      await flushPromises();

      expect(importSpy).not.toHaveBeenCalled();
      expect(postMessageSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          requestId: 'dirty-request',
          ok: false,
          message: expect.stringContaining('Save or cancel'),
        }),
        window.location.origin,
      );

      homePageTriggerController.cancel();
      dispatchTampermonkeyImport('clean-request');
      await flushPromises();

      expect(importSpy).toHaveBeenCalledWith(JSON.stringify({ imported: true }), String(simulator.activePlayerId));
      expect(postMessageSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          requestId: 'clean-request',
          ok: true,
          detectedFormat: 'main-site',
        }),
        window.location.origin,
      );
      expect(importSpy).toHaveBeenCalledOnce();
      expect(postMessageSpy).toHaveBeenCalledTimes(2);
    } finally {
      postMessageSpy.mockRestore();
      wrapper.unmount();
    }
  });
});

describe('HomeImportExportModal official estimate feedback', () => {
  it('distinguishes absent, zero and populated estimates across solo formats', async () => {
    const wrapper = mountModal();
    for (const detectedFormat of ['modern-solo', 'legacy-solo', 'modern-player-only']) {
      const result = detectedFormat === 'modern-solo' ? { detectedFormat, marketItemValues: null } : { detectedFormat };
      await runSoloImport(wrapper, result);
      expect(wrapper.text()).toContain(`Solo import success (${detectedFormat}).`);
      expect(wrapper.text()).not.toContain('Official estimates');
    }

    await runSoloImport(wrapper, {
      detectedFormat: 'modern-solo',
      marketItemValues: { '/items/foo': { 0: 100, 1: 250 } },
    });

    expect(wrapper.text()).toContain('Official estimates: 1 items.');

    await runSoloImport(wrapper, { detectedFormat: 'main-site-share-profile', marketItemValues: null });

    expect(wrapper.text()).toContain('Solo import success (main-site-share-profile).');
    expect(wrapper.text()).toContain('Official estimates: 0 items.');

    await runSoloImport(wrapper, { detectedFormat: 'main-site-current-character' });
    expect(wrapper.text()).toContain('Solo import success (main-site-current-character).');
    expect(wrapper.text()).toContain('Official estimates: 0 items.');
    wrapper.unmount();
  });

  it.each([
    ['main-site-current-character', runSoloImport],
    ['modern-group', runGroupImport],
  ])('separates synthetic and official counts for %s', async (detectedFormat, runImport) => {
    const wrapper = mountModal();
    const prices = { '/items/foo': { 0: 100 }, '/items/bar': { 2: 300 } };
    await runImport(wrapper, {
      detectedFormat,
      marketItemValues: prices,
      marketEstimateSource: 'synthetic',
    });

    expect(wrapper.text()).toContain('Synthetic mid-price estimates: 2 items');
    expect(wrapper.text()).toContain('may differ from MWITools by ~4-5%');
    expect(wrapper.text()).not.toContain('Official estimates:');

    await runImport(wrapper, {
      detectedFormat,
      marketItemValues: { ...prices, '/items/baz': { 0: 400 } },
      marketEstimateSource: 'official',
      syntheticItemHrids: ['/items/bar'],
    });

    expect(wrapper.text()).toContain('Official estimates: 2 items');
    expect(wrapper.text()).toContain('synthetic mid-price estimates: 1 items');
    expect(wrapper.text()).toContain('synthetic part not official');
    wrapper.unmount();
  });

  it('keeps group estimate feedback symmetric with solo imports', async () => {
    const wrapper = mountModal();
    await runGroupImport(wrapper, { detectedFormat: 'modern-group', marketItemValues: null });

    expect(wrapper.text()).toContain('Group import success (modern-group).');
    expect(wrapper.text()).not.toContain('Official estimates');
    expect(wrapper.text()).not.toContain('Labyrinth shop upgrade levels');

    await runGroupImport(wrapper, {
      detectedFormat: 'modern-group',
      marketItemValues: { '/items/foo': { 0: 100, 1: 250 }, '/items/bar': { 0: 200 } },
    });

    expect(wrapper.text()).toContain('Group import success (modern-group).');
    expect(wrapper.text()).toContain('Official estimates: 2 items.');
    wrapper.unmount();
  });
});

describe('HomeImportExportModal labyrinth shop overwrite feedback', () => {
  it('distinguishes reset and overwrite notices, clearing both for unchanged or absent levels', async () => {
    const wrapper = mountModal();
    await runSoloImport(wrapper, {
      detectedFormat: 'main-site-current-character',
      labyrinthUpgradesImport: { levelCount: 0, previousLevelCount: 5, changed: true, cleared: true },
    });

    expect(wrapper.text()).toContain('Solo import success (main-site-current-character).');
    expect(wrapper.text()).toContain('Labyrinth shop upgrade levels reset by main-site data');
    expect(wrapper.text()).toContain('5 manual level(s) cleared');

    await runSoloImport(wrapper, {
      detectedFormat: 'main-site-current-character',
      labyrinthUpgradesImport: { levelCount: 2, previousLevelCount: 1, changed: true, cleared: false },
    });

    expect(wrapper.text()).toContain('overwritten by main-site data: 2 level(s) (was 1)');
    expect(wrapper.text()).not.toContain('manual level(s) cleared');

    await runSoloImport(wrapper, {
      detectedFormat: 'main-site-current-character',
      labyrinthUpgradesImport: { levelCount: 3, previousLevelCount: 3, changed: false, cleared: false },
    });

    expect(wrapper.text()).not.toContain('Labyrinth shop upgrade levels');

    await runSoloImport(wrapper, { detectedFormat: 'main-site-current-character', labyrinthUpgradesImport: null });

    expect(wrapper.text()).not.toContain('Labyrinth shop upgrade levels');
    // 段组装不得留下空段/双空格：基础文案与估值行仍按单个空格相接（与旧实现逐字节一致）。
    expect(wrapper.text()).toContain('Solo import success (main-site-current-character). Official estimates: 0 items.');
    wrapper.unmount();
  });
});
