// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent } from 'vue';
import i18next, { ensureLanguageBundle, initI18n, resolveInitialLanguage } from '../../i18n/i18n.js';
import { useGameDataText } from '../useGameDataText.js';

const MISSING_KEY = 'common:__missing_key__';
const EN_ONLY_KEY = '__en_only_key__';
const EN_ONLY_LOOKUP = `common:${EN_ONLY_KEY}`;

describe('official i18n and getOfficialGameText language contracts', () => {
  it('resolves official bundles and explicit language requests in one session', async () => {
    // 用同一个默认中文会话验证英文包注册前后的行为。
    localStorage.removeItem('i18nextLng');
    let getOfficialGameText;
    const Host = defineComponent({
      setup() {
        ({ getOfficialGameText } = useGameDataText());
        return () => null;
      },
    });
    const wrapper = mount(Host);
    const hrid = '/items/gatherer_cape';
    const capeName = (language) => getOfficialGameText('itemNames', hrid, hrid, { language });
    try {
      const i18n = await initI18n();
      expect(resolveInitialLanguage()).toBe('zh');
      expect(resolveInitialLanguage('en')).toBe('en');
      expect(i18n.language).toBe('zh');
      expect(i18next.hasResourceBundle('en', 'translation')).toBe(false);
      expect(i18next.hasResourceBundle('en', 'common')).toBe(false);
      expect(i18next.t('translation:itemNames./items/gatherer_cape')).toBe('采集者披风');
      expect(i18next.t('translation:itemNames./items/gatherer_cape_refined')).toBe('采集者披风 ★');
      expect(i18next.t('common:menu.enhancement')).toBe('强化模拟');
      expect(i18next.t(MISSING_KEY)).toBe('__missing_key__');
      expect(i18next.t(MISSING_KEY, { defaultValue: 'Fallback copy' })).toBe('Fallback copy');
      expect(() => capeName('en')).toThrow(/\[getOfficialGameText\]/);
      expect(capeName('zh')).toBe('采集者披风');

      await ensureLanguageBundle('en');
      await ensureLanguageBundle('en');
      expect(i18next.hasResourceBundle('en', 'translation')).toBe(true);
      expect(i18next.hasResourceBundle('en', 'common')).toBe(true);
      expect(i18next.language).toBe('zh');
      expect(capeName('en')).toBe('Gatherer Cape');

      await i18next.changeLanguage('en');
      expect(i18next.t('translation:itemNames./items/gatherer_cape')).toBe('Gatherer Cape');
      expect(i18next.t('common:menu.enhancement')).toBe('Enhancement');
      i18next.addResource('en', 'common', EN_ONLY_KEY, 'English only copy');
      expect(i18next.t(EN_ONLY_LOOKUP)).toBe('English only copy');

      await i18next.changeLanguage('zh');
      expect(i18next.t(MISSING_KEY)).toBe('__missing_key__');
      expect(i18next.t(EN_ONLY_LOOKUP)).toBe(EN_ONLY_KEY);
    } finally {
      wrapper.unmount();
    }
  });
});
