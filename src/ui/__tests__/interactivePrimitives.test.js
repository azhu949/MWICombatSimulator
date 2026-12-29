// @vitest-environment jsdom

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';
import BaseModal from '../components/BaseModal.vue';
import DisclosurePanel from '../components/DisclosurePanel.vue';
import { Button } from '../components/ui/button/index.js';
import { applyTheme, initializeTheme, THEME_STORAGE_KEY, useTheme } from '../composables/useTheme.js';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../components/ui/accordion/index.js';
import { SearchCombobox } from '../components/ui/combobox/index.js';
import { NativeSelect } from '../components/ui/native-select/index.js';
import { NumberField } from '../components/ui/number-field/index.js';
import { Select, SelectContent, SelectItem, SelectTrigger } from '../components/ui/select/index.js';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs/index.js';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table/index.js';
import { useI18nText } from '../composables/useI18nText.js';
import i18next, { ensureLanguageBundle } from '../i18n/i18n.js';

beforeAll(() => {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }

  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  });
  Object.defineProperty(HTMLElement.prototype, 'hasPointerCapture', {
    configurable: true,
    value: () => false,
  });
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', {
    configurable: true,
    value: vi.fn(),
  });
  Object.defineProperty(HTMLElement.prototype, 'releasePointerCapture', {
    configurable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  document.body.innerHTML = '';
});

enableAutoUnmount(afterEach);

describe('theme persistence', () => {
  afterEach(() => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    document.documentElement.classList.remove('dark');
    delete document.documentElement.dataset.theme;
  });

  it('defaults to dark, restores light and persists manual toggles', () => {
    localStorage.removeItem(THEME_STORAGE_KEY);
    expect(initializeTheme()).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    applyTheme('light');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(initializeTheme()).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    const { toggleTheme, theme } = useTheme();
    toggleTheme();
    expect(theme.value).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });
});

describe('interactive shadcn-vue primitives', () => {
  it('applies compact button variants', () => {
    const wrapper = mount(Button, {
      props: { variant: 'outline', size: 'icon-sm' },
      slots: { default: 'Run' },
    });
    expect(wrapper.attributes('data-slot')).toBe('button');
    expect(wrapper.classes()).toContain('size-8');
    expect(wrapper.classes()).toContain('border-input');
  });

  it('opens and closes a disclosure through Reka Collapsible', async () => {
    const wrapper = mount(DisclosurePanel, {
      props: { title: 'Damage breakdown' },
      slots: { default: 'Details' },
      attachTo: document.body,
    });

    expect(wrapper.text()).not.toContain('Details');
    await wrapper.get('button').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Details');
    expect(wrapper.get('button').attributes('aria-expanded')).toBe('true');
  });

  it('renders BaseModal in a portal and reports button, escape, and backdrop close reasons', async () => {
    const wrapper = mount(BaseModal, {
      props: { open: true, title: 'Queue details' },
      slots: { default: 'Queued simulation' },
      attachTo: document.body,
    });
    await flushPromises();

    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog?.textContent).toContain('Queue details');
    expect(dialog?.textContent).toContain('Queued simulation');

    dialog.querySelector('button').click();
    await flushPromises();
    expect(wrapper.emitted('close')).toHaveLength(1);

    await wrapper.setProps({ open: false });
    await wrapper.setProps({ open: true });
    await flushPromises();
    const reopenedDialog = document.body.querySelector('[role="dialog"]');
    reopenedDialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();
    expect(wrapper.emitted('close')?.[1]?.[0]).toBe('escape');

    await wrapper.setProps({ open: false });
    await wrapper.setProps({ open: true });
    await flushPromises();
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    await flushPromises();
    expect(wrapper.emitted('close')?.[2]?.[0]).toBe('backdrop');
  });

  it('renders Table primitives as semantic table elements', () => {
    const Host = defineComponent({
      components: { Table, TableBody, TableCell, TableHead, TableHeader, TableRow },
      template: `
        <Table>
          <TableHeader>
            <TableRow><TableHead>Metric</TableHead></TableRow>
          </TableHeader>
          <TableBody>
            <TableRow><TableCell>Damage</TableCell></TableRow>
          </TableBody>
        </Table>
      `,
    });
    const wrapper = mount(Host);

    expect(wrapper.get('table').exists()).toBe(true);
    expect(wrapper.get('thead th').text()).toBe('Metric');
    expect(wrapper.get('tbody td').text()).toBe('Damage');
    expect(wrapper.findAll('tr')).toHaveLength(2);
  });

  it('forwards Tabs v-model and renders the selected panel', async () => {
    const Host = defineComponent({
      components: { Tabs, TabsContent, TabsList, TabsTrigger },
      setup() {
        const selected = ref('summary');
        return { selected };
      },
      template: `
        <Tabs v-model="selected">
          <TabsList>
            <TabsTrigger value="summary">Summary</TabsTrigger>
            <TabsTrigger value="details">Details</TabsTrigger>
          </TabsList>
          <TabsContent value="summary">Summary panel</TabsContent>
          <TabsContent value="details">Details panel</TabsContent>
        </Tabs>
      `,
    });
    const wrapper = mount(Host, { attachTo: document.body });

    expect(wrapper.text()).toContain('Summary panel');
    await wrapper.findAll('[data-slot="tabs-trigger"]')[1].trigger('mousedown', {
      button: 0,
      ctrlKey: false,
    });
    await flushPromises();

    expect(wrapper.vm.selected).toBe('details');
    expect(wrapper.text()).toContain('Details panel');
  });

  it('forwards aria-current to the Accordion trigger and keeps the open state controlled', async () => {
    const Host = defineComponent({
      components: { Accordion, AccordionContent, AccordionItem, AccordionTrigger },
      setup() {
        const openItems = ref([]);
        return { openItems };
      },
      template: `
        <Accordion type="multiple" v-model:model-value="openItems">
          <AccordionItem value="guide">
            <AccordionTrigger aria-current="true">Guide contents</AccordionTrigger>
            <AccordionContent>Anchor links</AccordionContent>
          </AccordionItem>
        </Accordion>
      `,
    });
    const wrapper = mount(Host, { attachTo: document.body });

    const trigger = wrapper.get('[data-slot="accordion-trigger"]');
    expect(trigger.attributes('aria-current')).toBe('true');
    expect(wrapper.get('h3').attributes('aria-current')).toBeUndefined();
    expect(wrapper.text()).not.toContain('Anchor links');

    // 外部写入 → 面板跟随展开（v-model 透传一旦断链，这里会红）。
    wrapper.vm.openItems = ['guide'];
    await nextTick();
    await flushPromises();
    expect(wrapper.text()).toContain('Anchor links');

    expect(trigger.attributes('data-state')).toBe('open');
    await trigger.trigger('click');
    await flushPromises();
    expect(wrapper.vm.openItems).toEqual([]);
  });

  it('labels the Number Field input and stops incrementing at its upper bound', async () => {
    const Host = defineComponent({
      components: { NumberField },
      setup() {
        const amount = ref(2);
        return { amount };
      },
      template: `
        <div>
          <label for="round-count">Rounds</label>
          <NumberField id="round-count" v-model="amount" :min="1" :max="3" increment-label="Increase rounds" />
        </div>
      `,
    });
    const wrapper = mount(Host);
    const label = wrapper.get('label').element;
    const input = wrapper.get('input').element;
    expect(input.id).toBe('round-count');
    expect(label.control).toBe(input);

    await flushPromises();
    const increment = wrapper.get('button[aria-label="Increase rounds"]');

    increment.element.dispatchEvent(
      new MouseEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        button: 0,
      }),
    );
    window.dispatchEvent(new Event('pointerup'));
    await flushPromises();
    expect(wrapper.vm.amount).toBe(3);
    expect(increment.attributes('disabled')).toBeDefined();
    wrapper.unmount();
  });

  it('preserves Native Select number modifiers and change events', async () => {
    const Host = defineComponent({
      components: { NativeSelect },
      setup() {
        const changes = ref(0);
        const selected = ref(1);
        return { changes, selected };
      },
      template: `
        <NativeSelect v-model.number="selected" @change="changes += 1">
          <option :value="1">One</option>
          <option :value="2">Two</option>
        </NativeSelect>
      `,
    });
    const wrapper = mount(Host);

    await wrapper.get('select').setValue('2');
    expect(wrapper.vm.selected).toBe(2);
    expect(wrapper.vm.changes).toBe(1);
  });

  it('filters and caps Combobox results before emitting a selection', async () => {
    const Host = defineComponent({
      components: { SearchCombobox },
      setup() {
        const selected = ref('');
        const options = [
          { value: 'alpha', label: 'Alpha' },
          { value: 'beta', label: 'Beta' },
          { value: 'gamma', label: 'Gamma' },
          { value: 'delta', label: 'Delta' },
        ];
        return { options, selected };
      },
      template: `
        <SearchCombobox
          v-model="selected"
          :options="options"
          :max-results="2"
          more-results-label="{count} more"
          placeholder="Search targets"
        />
      `,
    });
    const wrapper = mount(Host, { attachTo: document.body });
    const input = wrapper.get('input');
    expect(input.classes()).toContain('focus-visible:outline-none!');
    expect(wrapper.find('.lucide-search').exists()).toBe(false);

    await input.trigger('focus');
    await flushPromises();
    expect(document.body.textContent).toContain('2 more');

    await input.setValue('gam');
    await flushPromises();
    expect(document.body.textContent).toContain('Gamma');
    expect(document.body.textContent).not.toContain('Alpha');

    document.body.querySelector('[role="option"]').click();
    await flushPromises();
    expect(wrapper.vm.selected).toBe('gamma');
  });

  it('opens the full Combobox list and refreshes the chosen label when options change', async () => {
    const Host = defineComponent({
      components: { SearchCombobox },
      setup() {
        const selected = ref('alpha');
        const options = ref([
          { value: 'alpha', label: 'Alpha' },
          { value: 'beta', label: 'Beta' },
          { value: 'gamma', label: 'Gamma' },
        ]);
        return { options, selected };
      },
      template: `
        <SearchCombobox
          v-model="selected"
          :options="options"
          :max-results="2"
          more-results-label="{count} more"
          aria-label="Region"
        />
      `,
    });
    const wrapper = mount(Host, { attachTo: document.body });
    const input = wrapper.get('input');

    await flushPromises();
    expect(input.element.value).toBe('Alpha');
    await input.trigger('focus');
    await flushPromises();

    const content = document.getElementById(input.attributes('aria-controls'));
    const optionLabels = Array.from(document.body.querySelectorAll('[role="option"]')).map((option) =>
      option.textContent.trim(),
    );
    expect(content?.closest('[data-reka-popper-content-wrapper]')).not.toBeNull();
    expect(optionLabels).toEqual(['Alpha', 'Beta']);
    expect(document.body.textContent).toContain('1 more');

    document.body.querySelectorAll('[role="option"]')[1].click();
    await flushPromises();
    expect(wrapper.vm.selected).toBe('beta');
    wrapper.vm.options = [
      { value: 'alpha', label: '阿尔法' },
      { value: 'beta', label: '贝塔' },
    ];
    await flushPromises();
    expect(input.element.value).toBe('贝塔');
  });

  it('maps an empty-string option through Reka Combobox without changing the public value', async () => {
    const Host = defineComponent({
      components: { SearchCombobox },
      setup() {
        const selected = ref('alpha');
        const options = [
          { value: '', label: 'None' },
          { value: 'alpha', label: 'Alpha' },
        ];
        return { options, selected };
      },
      template: `<SearchCombobox v-model="selected" :options="options" aria-label="Equipment" />`,
    });
    const wrapper = mount(Host, { attachTo: document.body });
    const input = wrapper.get('input');

    await input.trigger('focus');
    await flushPromises();
    const options = document.body.querySelectorAll('[role="option"]');
    expect(options).toHaveLength(2);
    expect(options[0].textContent).toContain('None');

    options[0].click();
    await flushPromises();
    expect(wrapper.vm.selected).toBe('');
    expect(input.element.value).toBe('None');
    wrapper.unmount();
  });

  it('forwards Select v-model through a keyboard selection', async () => {
    const Host = defineComponent({
      components: { Select, SelectContent, SelectItem, SelectTrigger },
      setup() {
        const selected = ref('strict');
        return { selected };
      },
      template: `
        <Select v-model="selected">
          <SelectTrigger aria-label="Scoring mode" />
          <SelectContent>
            <SelectItem value="strict">Strict</SelectItem>
            <SelectItem value="composite">Composite</SelectItem>
          </SelectContent>
        </Select>
      `,
    });
    const wrapper = mount(Host, { attachTo: document.body });
    const trigger = wrapper.get('[data-slot="select-trigger"]');

    await trigger.trigger('keydown', { key: 'ArrowDown' });
    await flushPromises();
    const options = document.body.querySelectorAll('[role="option"]');
    options[1].dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: 'Enter',
      }),
    );
    await flushPromises();

    expect(wrapper.vm.selected).toBe('composite');
    expect(trigger.text()).toContain('Composite');
    wrapper.unmount();
  });
});

describe('Select language refresh', () => {
  it('refreshes the selected label without reopening the menu', async () => {
    // 首次切换前直接预载，覆盖尚未初始化时的语言包注册。
    expect(i18next.isInitialized).toBeFalsy();
    await ensureLanguageBundle('en');
    expect(i18next.isInitialized).toBe(true);
    expect(i18next.hasResourceBundle('en', 'translation')).toBe(true);
    expect(i18next.hasResourceBundle('en', 'common')).toBe(true);
    await i18next.changeLanguage('en');
    expect(i18next.t('common:menu.enhancement')).toBe('Enhancement');
    const Host = defineComponent({
      components: { Select, SelectContent, SelectItem, SelectTrigger },
      setup() {
        const selected = ref('strict');
        const { language } = useI18nText();
        return { language, selected };
      },
      template: `
        <Select v-model="selected">
          <SelectTrigger aria-label="Scoring mode" />
          <SelectContent>
            <SelectItem value="strict">{{ language === "zh" ? "严格" : "Strict" }}</SelectItem>
          </SelectContent>
        </Select>
      `,
    });
    const wrapper = mount(Host, { attachTo: document.body });
    await flushPromises();

    expect(wrapper.get('[data-slot="select-trigger"]').text()).toContain('Strict');
    await i18next.changeLanguage('zh');
    await flushPromises();
    expect(wrapper.get('[data-slot="select-trigger"]').text()).toContain('严格');

    wrapper.unmount();
    document.body.innerHTML = '';
    await i18next.changeLanguage('en');
  });
});

describe('Initial locale bundle failure', () => {
  it('falls back to the default language when the initial bundle fails to load', async () => {
    // 重新加载模块得到未被 init 污染的 i18n 实例，并把语言包加载器替换为必然失败。
    vi.resetModules();
    vi.doMock('../i18n/localeBundles.js', () => ({
      DEFAULT_LANGUAGE: 'zh',
      loadLocaleBundle: vi.fn().mockRejectedValue(new Error('locale bundle unavailable')),
    }));
    localStorage.setItem('i18nextLng', 'en');
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const freshI18n = await import('../i18n/i18n.js');
    await expect(freshI18n.initI18n()).resolves.toBeDefined();
    expect(freshI18n.default.language).toBe('zh');
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('falling back'), expect.any(Error));

    warnSpy.mockRestore();
    localStorage.removeItem('i18nextLng');
    vi.doUnmock('../i18n/localeBundles.js');
    vi.resetModules();
  });
});
