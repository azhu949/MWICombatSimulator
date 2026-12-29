// @vitest-environment jsdom

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import PatchNoteSections from '../components/PatchNoteSections.vue';
import PatchNotesPage from '../pages/PatchNotesPage.vue';
import i18next, { ensureLanguageBundle, initI18n } from '../i18n/i18n.js';
import { loadPatchNoteCatalog, resolvePatchNoteEntries } from '../patchNotes.js';

// jsdom 无原生 IntersectionObserver，用可手动触发回调的 stub 捕获实例，
// 以便直接驱动 scroll-spy 的可见性状态。
let observerInstance = null;
let scrollIntoViewMock = null;

class IntersectionObserverStub {
  constructor(callback) {
    this.callback = callback;
    this.observed = [];
    observerInstance = this;
  }

  observe(target) {
    this.observed.push(target);
  }

  unobserve(target) {
    this.observed = this.observed.filter((item) => item !== target);
  }

  disconnect() {
    this.observed = [];
  }

  trigger(entries) {
    this.callback(entries, this);
  }
}

beforeAll(async () => {
  await initI18n();
  // 预热补丁目录：真实启动中由 App 先行加载，页面随后进入时命中缓存；
  // 测试里预载可避免首个用例与动态 import 冷启动的时序竞争。
  await loadPatchNoteCatalog();
  vi.stubGlobal('IntersectionObserver', IntersectionObserverStub);
  scrollIntoViewMock = vi.fn();
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: scrollIntoViewMock,
  });
});

afterAll(() => {
  // 还原 beforeAll 对 HTMLElement.prototype 的改写，保持测试独立性
  // （vi.unstubAllGlobals 只还原 vi.stubGlobal 的全局，不覆盖 defineProperty）。
  delete HTMLElement.prototype.scrollIntoView;
  vi.unstubAllGlobals();
});

afterEach(() => {
  observerInstance = null;
  scrollIntoViewMock?.mockClear();
  document.body.innerHTML = '';
});

describe('PatchNotesPage scroll-spy behavior', () => {
  it('updates the initial highlight on clicks and follows the topmost visible card while scrolling', async () => {
    const wrapper = mount(PatchNotesPage, { attachTo: document.body });
    await flushPromises();

    const buttons = wrapper.findAll('nav button');
    expect(buttons.length).toBeGreaterThanOrEqual(2);
    expect(buttons[0].classes()).toContain('bg-primary/10');
    expect(buttons[1].classes()).not.toContain('bg-primary/10');

    await buttons[1].trigger('click');

    expect(scrollIntoViewMock).toHaveBeenCalled();
    expect(buttons[1].classes()).toContain('bg-primary/10');
    expect(buttons[0].classes()).not.toContain('bg-primary/10');

    const articles = wrapper.findAll('article');
    expect(articles.length).toBeGreaterThanOrEqual(2);

    // 点击后第二张卡片高亮。两张卡片同时可见时应按文档顺序切回第一张。
    observerInstance.trigger([
      { target: articles[1].element, isIntersecting: true },
      { target: articles[0].element, isIntersecting: true },
    ]);
    await nextTick();
    expect(buttons[0].classes()).toContain('bg-primary/10');
    expect(buttons[1].classes()).not.toContain('bg-primary/10');

    observerInstance.trigger([{ target: articles[0].element, isIntersecting: false }]);
    await nextTick();
    expect(buttons[1].classes()).toContain('bg-primary/10');
    expect(buttons[0].classes()).not.toContain('bg-primary/10');

    observerInstance.trigger(articles.map((article) => ({ target: article.element, isIntersecting: false })));
    await nextTick();

    for (const button of buttons) {
      expect(button.classes()).not.toContain('bg-primary/10');
    }

    wrapper.unmount();
  });
});

describe('Patch notes content', () => {
  it('re-resolves entry texts after the language switches', async () => {
    const wrapper = mount(PatchNotesPage, { attachTo: document.body });
    await flushPromises();

    const catalog = await loadPatchNoteCatalog();
    const [latest] = resolvePatchNoteEntries(catalog, 'zh');
    const zhLabel = latest.label;
    const enLabel = catalog[latest.entryId].label.en;
    const firstTitle = () => wrapper.get('article h3').text();
    expect(firstTitle()).toBe(zhLabel);
    expect(wrapper.get('nav button').text()).toBe(zhLabel);
    const notes = ['newFeatures', 'improvements', 'bugFixes'].flatMap((key) => latest.sections[key] ?? []);
    expect(
      wrapper
        .get('article')
        .findAll('ul li')
        .map((item) => item.text()),
    ).toEqual(notes);

    await ensureLanguageBundle('en');
    await i18next.changeLanguage('en');
    await flushPromises();
    await nextTick();
    expect(firstTitle()).toBe(enLabel);
    expect(wrapper.get('nav button').text()).toBe(enLabel);

    // 恢复默认语言，保持与其它 scroll-spy 用例的隔离。
    await i18next.changeLanguage('zh');
    await flushPromises();
    await nextTick();
    expect(firstTitle()).toBe(zhLabel);

    wrapper.unmount();
  });

  it('handles empty entries and renderable section content', async () => {
    const wrapper = mount(PatchNoteSections);
    expect(wrapper.text()).toBe(i18next.t('common:vue.app.patchNotesEmpty'));
    await wrapper.setProps({ sections: { bugFixes: ['Fix'], improvements: [], newFeatures: ['Feature'] } });
    expect(wrapper.findAll('section')).toHaveLength(2);
    expect(wrapper.findAll('ul li').map((item) => item.text())).toEqual(['Feature', 'Fix']);
    wrapper.unmount();
  });
});
