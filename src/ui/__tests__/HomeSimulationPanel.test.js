// @vitest-environment jsdom

import { nextTick, ref } from 'vue';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount } from '@vue/test-utils';
import { initI18n } from '../i18n/i18n.js';
import HomeSimulationPanel from '../components/home/HomeSimulationPanel.vue';
import HomeExperimentalModal from '../components/home/HomeExperimentalModal.vue';
import { useSimulatorStore } from '../../stores/simulatorStore.js';

beforeAll(async () => {
  localStorage.setItem('i18nextLng', 'en');
  await initI18n();
});

beforeEach(() => {
  localStorage.clear();
  setActivePinia(createPinia());
});

afterEach(() => {
  vi.useRealTimers();
});

const SelectStub = { name: 'SelectStub', props: ['disabled'], template: '<div><slot /></div>' };
const SelectItemStub = { name: 'SelectItemStub', template: '<span><slot /></span>' };

function mountPanel() {
  return mount(HomeSimulationPanel, {
    props: {
      snapshotController: {
        statusText: ref(''),
        statusClass: ref(''),
        save: vi.fn(),
        load: vi.fn(),
      },
    },
    global: {
      stubs: {
        SearchCombobox: true,
        Select: SelectStub,
        SelectTrigger: { template: "<button type='button'><slot /></button>" },
        SelectContent: { template: '<div><slot /></div>' },
        SelectItem: SelectItemStub,
      },
    },
  });
}

function communityExpInput(wrapper) {
  return wrapper.findAll('input[type="number"]').find((input) => input.attributes('max') === '99');
}

describe('HomeSimulationPanel', () => {
  it('debounces numeric edits and flushes only the pending change on unmount', async () => {
    vi.useFakeTimers();
    const simulator = useSimulatorStore();
    const persist = vi.spyOn(simulator, 'persistSimulationUiSettings');
    const wrapper = mountPanel();
    const input = communityExpInput(wrapper);

    expect(input).toBeTruthy();
    expect(persist).not.toHaveBeenCalled();

    await input.setValue('21');
    await input.setValue('200');

    expect(persist).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(249);
    expect(persist).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    expect(persist).toHaveBeenCalledOnce();
    expect(JSON.parse(localStorage.getItem('mwi.simulation.ui.v1'))).toMatchObject({ comExp: 99 });
    await vi.advanceTimersByTimeAsync(250);
    expect(persist).toHaveBeenCalledOnce();
    persist.mockClear();
    await input.setValue('33');
    expect(persist).not.toHaveBeenCalled();
    wrapper.unmount();

    expect(persist).toHaveBeenCalledOnce();
    expect(JSON.parse(localStorage.getItem('mwi.simulation.ui.v1'))).toMatchObject({ comExp: 33 });
    await vi.advanceTimersByTimeAsync(250);
    expect(persist).toHaveBeenCalledOnce();
  });

  function pricingSelectByAriaLabel(wrapper, label) {
    const triggers = wrapper.findAll(`button[aria-label="${label}"]`);
    expect(triggers).toHaveLength(1);
    return wrapper.findAllComponents(SelectStub).find((select) => select.element.contains(triggers[0].element));
  }

  it('renders both pricing selects with their defaults and locks them during runs and scans', async () => {
    const simulator = useSimulatorStore();
    const wrapper = mountPanel();

    const valuationSelect = pricingSelectByAriaLabel(wrapper, 'Non-tradable Valuation (Cowbells/Capes)');
    const taxSelect = pricingSelectByAriaLabel(wrapper, 'Revenue Tax');

    expect(valuationSelect).toBeTruthy();
    expect(taxSelect).toBeTruthy();
    expect(valuationSelect.props('disabled')).toBe(false);
    expect(taxSelect.props('disabled')).toBe(false);

    // 估值开关：开/关两项；计税：仅「计税 / 不计税」两项——'all' 档已移除。
    expect(valuationSelect.text()).toContain('Enabled (cowbell = bag/10, capes = mirror)');
    expect(valuationSelect.text()).toContain('Disabled (vendor fallback, legacy behavior)');
    expect(taxSelect.text()).toContain('Tax');
    expect(taxSelect.text()).toContain('No tax');
    expect(taxSelect.findAllComponents(SelectItemStub)).toHaveLength(2);

    // 控件 v-model 绑定 store：默认 true / 'market'（迁移前后行为不变锚点）。
    expect(simulator.pricing.nonTradableValuation).toBe(true);
    expect(simulator.pricing.taxMode).toBe('market');

    for (const [runtime, flag] of [
      [simulator.runtime, 'isRunning'],
      [simulator.advisor.runtime, 'scanInFlight'],
    ]) {
      for (const busy of [true, false]) {
        runtime[flag] = busy;
        await nextTick();
        expect(valuationSelect.props('disabled'), flag).toBe(busy);
        expect(taxSelect.props('disabled'), flag).toBe(busy);
      }
    }
    wrapper.unmount();
  });

  function simulationRoundsInput(wrapper) {
    return wrapper.findAll('input[type="number"]').find((input) => input.attributes('max') === '100');
  }

  it('binds and persists the single-scope round count and hides it in batch scopes', async () => {
    vi.useFakeTimers();
    const simulator = useSimulatorStore();
    const wrapper = mountPanel();

    const input = simulationRoundsInput(wrapper);
    expect(input).toBeTruthy();
    expect(input.attributes('min')).toBe('1');
    expect(input.element.value).toBe('1');
    expect(wrapper.text()).toContain('(Multiple rounds with different seeds for robust statistics.)');

    await input.setValue('12');
    expect(simulator.simulationSettings.simulationRounds).toBe(12);

    await vi.advanceTimersByTimeAsync(250);
    expect(JSON.parse(localStorage.getItem('mwi.simulation.ui.v1'))).toMatchObject({ simulationRounds: 12 });

    simulator.setRunScope('all_group_zones');
    await nextTick();

    expect(simulationRoundsInput(wrapper)).toBeUndefined();
    wrapper.unmount();
  });

  it('wires the simulation, import and configuration rows and switches actions during a run', async () => {
    const wrapper = mountPanel();
    const rows = wrapper.findAll('[data-home-action-row]');
    expect(rows).toHaveLength(3);
    expect(rows.map((row) => row.attributes('data-home-action-row'))).toEqual([
      'simulation',
      'import',
      'configuration',
    ]);
    expect(rows.map((row) => row.findAll('button').length)).toEqual([2, 1, 7]);
    expect(rows[1].attributes('data-tm-import-anchor')).toBe('simulator-home-actions');
    expect(rows[1].find('[data-tm-import-reference="import-export"]').exists()).toBe(true);
    for (const row of rows) expect(row.classes()).toContain('flex-wrap');

    for (const button of rows[2].findAll('button')) await button.trigger('click');
    for (const event of [
      'open-house-rooms',
      'open-achievements',
      'open-guild-buffs',
      'open-experimental',
      'open-snapshot-info',
    ])
      expect(wrapper.emitted(event)).toHaveLength(1);
    expect(wrapper.props('snapshotController').save).toHaveBeenCalledOnce();
    expect(wrapper.props('snapshotController').load).toHaveBeenCalledOnce();
    await wrapper.find('[data-tm-import-reference="import-export"]').trigger('click');
    expect(wrapper.emitted('open-import-export')).toHaveLength(1);

    const simulator = useSimulatorStore();
    const start = vi.spyOn(simulator, 'startSimulation').mockImplementation(() => {});
    const stop = vi.spyOn(simulator, 'stopSimulation').mockImplementation(() => {});
    const buttons = rows[0].findAll('button');
    expect(buttons[0].element.disabled).toBe(false);
    expect(buttons[1].element.disabled).toBe(true);
    await buttons[0].trigger('click');
    expect(start).toHaveBeenCalledOnce();
    simulator.runtime.isRunning = true;
    await nextTick();
    expect(buttons[0].element.disabled).toBe(true);
    expect(buttons[1].element.disabled).toBe(false);
    await buttons[1].trigger('click');
    expect(stop).toHaveBeenCalledOnce();
    wrapper.unmount();
  });
});

describe('HomeExperimentalModal', () => {
  function findButton(wrapper, label) {
    return wrapper.findAll('button').find((button) => button.text() === label);
  }

  function mountModal() {
    return mount(HomeExperimentalModal, {
      props: { open: true },
      global: {
        stubs: {
          BaseModal: { props: ['open'], template: '<div v-if="open"><slot /></div>' },
        },
      },
    });
  }

  it('persists timeline visualization changes', async () => {
    const wrapper = mountModal();
    const simulator = useSimulatorStore();
    const persist = vi.spyOn(simulator, 'persistSimulationUiSettings');
    const visualizationToggle = wrapper.find('input[type="checkbox"]');
    const nextValue = !simulator.simulationSettings.enableHpMpVisualization;

    await visualizationToggle.setValue(nextValue);
    await flushPromises();

    expect(simulator.simulationSettings.enableHpMpVisualization).toBe(nextValue);
    expect(persist).toHaveBeenCalled();
    wrapper.unmount();
  });

  it('retains the selected file while resetting the input and supports clearing it', async () => {
    const wrapper = mountModal();
    const input = wrapper.find('input[type="file"]');
    const file = {
      name: 'batch.json',
      text: vi.fn().mockResolvedValue('[]'),
    };
    Object.defineProperty(input.element, 'files', {
      configurable: true,
      value: [file],
    });

    await input.trigger('change');

    expect(input.element.value).toBe('');
    expect(wrapper.text()).toContain('Selected file: batch.json');
    expect(findButton(wrapper, 'Upload & Run').attributes('disabled')).toBeUndefined();

    await findButton(wrapper, 'Upload & Run').trigger('click');
    await flushPromises();

    expect(file.text).toHaveBeenCalledOnce();
    expect(wrapper.text()).toContain('Completed 0 cases.');

    await input.trigger('change');
    expect(wrapper.text()).toContain('Selected file: batch.json');

    await findButton(wrapper, 'Clear').trigger('click');

    expect(findButton(wrapper, 'Upload & Run').attributes('disabled')).toBeDefined();
    expect(findButton(wrapper, 'Clear')).toBeUndefined();
    wrapper.unmount();
  });

  it('runs with neutral buffs and cancels only the active worker on a rerun', async () => {
    const wrapper = mountModal();
    const simulator = useSimulatorStore();
    const runSimulation = vi
      .spyOn(simulator, 'runSingleSimulationPayloadWithDedicatedWorker')
      .mockResolvedValue({ encounters: 1 });
    const runSharedSimulation = vi.spyOn(simulator, 'runSingleSimulationPayload');
    const input = wrapper.find('input[type="file"]');
    const file = {
      name: 'neutral-defaults.json',
      text: vi.fn().mockResolvedValue(
        JSON.stringify([
          {
            name: 'neutral-defaults',
            players: [{ id: '1' }],
            zoneHrid: '/actions/combat/test_zone',
          },
        ]),
      ),
    };
    Object.defineProperty(input.element, 'files', {
      configurable: true,
      value: [file],
    });

    expect(simulator.simulationSettings.comExp).toBe(20);
    expect(simulator.simulationSettings.comDrop).toBe(20);

    await input.trigger('change');
    await findButton(wrapper, 'Upload & Run').trigger('click');
    await flushPromises();

    expect(runSimulation).toHaveBeenCalledOnce();
    expect(runSharedSimulation).not.toHaveBeenCalled();
    expect(runSimulation.mock.calls[0][2]).toMatchObject({ scope: 'experimental' });
    expect(runSimulation.mock.calls[0][0].extra).toMatchObject({
      mooPass: false,
      comExp: 0,
      comDrop: 0,
      enableHpMpVisualization: false,
    });
    expect(wrapper.text()).toContain('Completed 1 cases.');

    let rejectRun;
    const cancel = vi.fn(() => {
      const error = new Error('Simulation cancelled.');
      error.code = 'cancelled';
      rejectRun(error);
    });
    runSimulation.mockImplementation(
      (_payload, _onProgress, options) =>
        new Promise((_resolve, reject) => {
          rejectRun = reject;
          options.onHandle({ scope: options.scope, cancel });
        }),
    );
    await findButton(wrapper, 'Upload & Run').trigger('click');
    await flushPromises();
    await findButton(wrapper, 'Cancel').trigger('click');
    await flushPromises();

    expect(cancel).toHaveBeenCalledOnce();
    expect(runSimulation).toHaveBeenCalledTimes(2);
    expect(runSharedSimulation).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('Cancelled.');
    wrapper.unmount();
  });
});
