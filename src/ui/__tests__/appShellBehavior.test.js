// @vitest-environment jsdom

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createRouter, createMemoryHistory } from 'vue-router';
import { defineComponent, nextTick, reactive } from 'vue';
import AppSidebar from '../components/AppSidebar.vue';
import CombatCommandBar from '../components/CombatCommandBar.vue';
import PlayerCardsStrip from '../components/PlayerCardsStrip.vue';
import { Sidebar, SidebarProvider, SidebarTrigger } from '../components/ui/sidebar/index.js';
import {
  IMPORT_SCRIPT_DETECTED_ATTRIBUTE,
  IMPORT_SCRIPT_VERSION_ATTRIBUTE,
  IMPORT_SCRIPT_STATUS_LEGACY,
  IMPORT_SCRIPT_STATUS_OUTDATED,
  IMPORT_SCRIPT_STATUS_MISSING,
} from '../../services/mainSiteImportScriptStatus.js';
import { useMainSiteImportScriptStatus } from '../composables/useMainSiteImportScriptStatus.js';
import appRouter from '../router/index.js';
import { appScrollBehavior } from '../router/scrollBehavior.js';
import ImportScriptChannelDialog from '../components/ImportScriptChannelDialog.vue';
import { initI18n } from '../i18n/i18n.js';
import {
  GREASYFORK_MAIN_SITE_IMPORT_SCRIPT_URL,
  IMPORT_SCRIPT_CHANNEL_GREASYFORK,
  IMPORT_SCRIPT_CHANNEL_SITE,
} from '../config/importScriptDistribution.js';

const EmptyPage = { template: '<div />' };

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        path: '/home',
        name: 'home',
        component: EmptyPage,
        meta: { navLabelKey: 'home', navLabel: 'Home', navGroup: 'simulation', navOrder: 1 },
      },
      {
        path: '/queue',
        name: 'queue',
        component: EmptyPage,
        meta: { navLabelKey: 'queue', navLabel: 'Queue', navGroup: 'support', navOrder: 2 },
      },
      {
        path: '/enhancement',
        name: 'enhancement',
        component: EmptyPage,
        meta: { navLabelKey: 'enhancement', navLabel: 'Enhancement', navGroup: 'tools', navOrder: 3 },
      },
      {
        path: '/multi-results',
        name: 'multi-results',
        component: EmptyPage,
        meta: { navLabelKey: 'multiResults', navLabel: 'Multi-round', navGroup: 'support', navOrder: 4 },
      },
      {
        path: '/advisor',
        name: 'advisor',
        component: EmptyPage,
        meta: { navLabelKey: 'advisor', navLabel: 'Advisor', navGroup: 'simulation', navOrder: 5 },
      },
      {
        path: '/patch-notes',
        name: 'patch-notes',
        component: EmptyPage,
        meta: { navLabelKey: 'patchNotes', navLabel: 'Patch Notes', navHidden: true },
      },
    ],
  });
}

// 资产分行为用例共用：合法快照（徽章/面板可渲染，明细文本非空可复制）。
const assetScoreSnapshot = {
  totalGold: 1_000_000,
  sections: { equipment: 1_000_000, house: 0, abilities: 0, shrine: 0 },
  items: { equipment: [], houseRooms: [], abilities: [], shrine: [] },
};

// Teleport 到 body 的明细面板选择器（z-[100] 类名含方括号，querySelector 需转义）。
const assetScorePanelSelector = '.fixed.z-\\[100\\]';

function mountPlayerCardsStrip(assetScore) {
  return mount(PlayerCardsStrip, {
    props: {
      players: [{ id: 'player-1', name: 'Player One', selected: true, assetScore }],
    },
  });
}

describe('simulation navigation', () => {
  it('keeps lazy simulation routes ordered and patch notes outside the combat navigation', () => {
    const routes = appRouter.getRoutes();
    const navigation = routes.filter((route) => route.meta.navGroup);
    expect(navigation.map((route) => route.name)).toEqual(
      expect.arrayContaining([
        'home',
        'advisor',
        'enhancement',
        'skilling',
        'queue',
        'multi-results',
        'settings',
        'guide',
      ]),
    );
    for (const route of navigation) {
      expect(typeof route.components.default, route.name).toBe('function');
      expect(route.meta.navLabelKey, route.name).toBeTruthy();
    }

    for (const name of ['enhancement', 'skilling', 'guide']) {
      const route = routes.find((entry) => entry.name === name);
      expect(route.path).toBe(`/${name}`);
      expect(route.meta.showCombatToolbar).toBe(false);
    }
    expect(routes.some((route) => route.path === '/guide/en')).toBe(false);

    const patchNotes = routes.find((route) => route.name === 'patch-notes');
    expect(patchNotes.path).toBe('/patch-notes');
    expect(typeof patchNotes.components.default).toBe('function');
    expect(patchNotes.meta).toMatchObject({ showCombatToolbar: false, navHidden: true });

    let previousOrder = routes.find((route) => route.name === 'advisor').meta.navOrder;
    for (const [name, label, navOrder] of [
      ['food-optimizer', 'foodOptimizer', 2.5],
      ['trigger-optimizer', 'triggerOptimizer', 2.6],
      ['budget-optimizer', 'budgetOptimizer', 2.7],
      ['dungeon-calculator', 'dungeonCalculator', 2.8],
    ]) {
      const route = routes.find((entry) => entry.name === name);
      expect(route.path).toBe(`/${name}`);
      expect(route.meta).toMatchObject({
        showCombatToolbar: false,
        navLabelKey: `common:menu.${label}`,
        navGroup: 'simulation',
        navOrder,
      });
      expect(route.meta.navOrder).toBeGreaterThan(previousOrder);
      previousOrder = route.meta.navOrder;
    }
  });

  it('covers saved positions, same-page navigation, hash offsets, and route resets', () => {
    const savedPosition = { left: 12, top: 345 };
    const home = { path: '/home', hash: '' };
    const from = { path: '/guide', hash: '#combat' };
    const to = { path: '/guide', hash: '#queue' };
    expect(appScrollBehavior(to, from, savedPosition)).toBe(savedPosition);
    expect(appScrollBehavior(home, home, null)).toBe(false);
    expect(appScrollBehavior(home, { path: '/queue' }, null)).toEqual({ top: 0 });
    expect(appScrollBehavior(to, from, null)).toEqual({ el: '#queue', top: 144 });

    const header = document.createElement('header');
    header.className = 'sticky';
    header.getBoundingClientRect = () => ({ height: 296 });
    document.body.appendChild(header);
    try {
      expect(appScrollBehavior(to, from, null)).toEqual({ el: '#queue', top: 312 });
    } finally {
      header.remove();
    }
  });
});

describe('useMainSiteImportScriptStatus evidence branches', () => {
  const DETECTION_MEMORY_KEY = 'mwi.importScript.detection.v2';

  let host;

  beforeEach(() => localStorage.clear());

  function readStatus() {
    let state;
    host = mount(
      defineComponent({
        setup() {
          state = useMainSiteImportScriptStatus();
          return () => null;
        },
      }),
    );
    return state;
  }
  afterEach(() => {
    host?.unmount();
    document.body.innerHTML = '';
    document.documentElement.removeAttribute(IMPORT_SCRIPT_DETECTED_ATTRIBUTE);
    document.documentElement.removeAttribute(IMPORT_SCRIPT_VERSION_ATTRIBUTE);
    localStorage.clear();
  });

  it('starts missing and reads a script marker injected after mount', async () => {
    const { detected, installedVersion, status } = readStatus();
    expect(detected.value).toBe(false);
    expect(status.value).toBe(IMPORT_SCRIPT_STATUS_MISSING);

    document.documentElement.setAttribute(IMPORT_SCRIPT_DETECTED_ATTRIBUTE, '1');
    document.documentElement.setAttribute(IMPORT_SCRIPT_VERSION_ATTRIBUTE, ' 0.1.51 ');
    await flushPromises();
    expect(detected.value).toBe(true);
    expect(installedVersion.value).toBe('0.1.51');
  });

  it('detects a legacy script by its injected control alone', () => {
    document.body.innerHTML = '<div id="mwi-tm-import-button"></div>';
    const { detected, installedVersion, status } = readStatus();
    expect(detected.value).toBe(true);
    expect(installedVersion.value).toBe('');
    expect(status.value).toBe(IMPORT_SCRIPT_STATUS_LEGACY);
  });

  // 新版脚本在所有匹配页面写标记，标记缺席时只能沿用旧版的无版本记忆。
  it.each([
    ['', IMPORT_SCRIPT_STATUS_LEGACY],
    ['0.1.51', IMPORT_SCRIPT_STATUS_MISSING],
  ])('resolves remembered version "%s" without a current marker', (version, expected) => {
    localStorage.setItem(DETECTION_MEMORY_KEY, JSON.stringify({ detectedAt: Date.now(), version }));
    const { detected, installedVersion, status } = readStatus();
    expect(detected.value).toBe(expected === IMPORT_SCRIPT_STATUS_LEGACY);
    expect(installedVersion.value).toBe('');
    expect(status.value).toBe(expected);
  });
});

describe('application shell behavior', () => {
  let sidebarWrapper;

  function mountSidebar(router, sidebarProps = {}) {
    sidebarWrapper = mount(
      defineComponent({
        components: { AppSidebar, SidebarProvider },
        setup: () => ({ sidebarProps }),
        template: '<SidebarProvider><AppSidebar version="1.0.0" v-bind="sidebarProps" /></SidebarProvider>',
      }),
      { global: { plugins: [router] }, attachTo: document.body },
    );
    return sidebarWrapper;
  }

  async function mountSidebarAt(path, sidebarProps) {
    const router = createTestRouter();
    await router.push(path);
    await router.isReady();
    return { router, wrapper: mountSidebar(router, sidebarProps) };
  }

  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute(IMPORT_SCRIPT_DETECTED_ATTRIBUTE);
    document.documentElement.removeAttribute(IMPORT_SCRIPT_VERSION_ATTRIBUTE);
  });
  afterEach(() => {
    sidebarWrapper?.unmount();
    sidebarWrapper = undefined;
    document.body.innerHTML = '';
    document.documentElement.removeAttribute(IMPORT_SCRIPT_DETECTED_ATTRIBUTE);
    document.documentElement.removeAttribute(IMPORT_SCRIPT_VERSION_ATTRIBUTE);
    // 复制用例会启用 fake timers；若单用例中途失败，这里兜底恢复真实时钟，
    // 避免假时钟泄漏导致后续用例的 flushPromises（setImmediate 实现）悬挂。
    vi.useRealTimers();
  });

  it('opens the import script update channel chooser instead of navigating directly', async () => {
    // 待更新状态：脚本可能来自站点或 GreasyFork，状态行必须变成弹窗按钮而不是直链。
    document.documentElement.setAttribute(IMPORT_SCRIPT_DETECTED_ATTRIBUTE, '1');
    document.documentElement.setAttribute(IMPORT_SCRIPT_VERSION_ATTRIBUTE, '0.0.1');

    const { wrapper } = await mountSidebarAt('/home');
    await flushPromises();

    const entry = wrapper.get('[data-main-site-import-script-status]');
    expect(entry.element.tagName).toBe('BUTTON');
    expect(entry.attributes('aria-haspopup')).toBe('dialog');
    expect(entry.attributes('data-import-script-status')).toBe('outdated');
    expect(entry.attributes('data-import-script-action')).toBe('choose-channel');

    await entry.trigger('click');
    await flushPromises();

    const dialog = document.body.querySelector('[role="dialog"]');
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain('Update Import Script');
    expect(dialog.querySelectorAll('[data-import-script-channel]')).toHaveLength(2);
  });

  it('keeps the home and advisor entries in ironcow mode and keeps the bottom utility entries', async () => {
    const { wrapper } = await mountSidebarAt('/home', { ironcowMode: true });

    // 铁牛模式第一期开放「首页」（数据导入入口）与「刷图推荐」：导航只保留这两个
    // 入口，其余页面不渲染（点击后会落到筹备中空态，因此不暴露）。
    expect(wrapper.findAll('a').some((link) => link.text().includes('Home'))).toBe(true);
    expect(wrapper.findAll('a').some((link) => link.text().includes('Advisor'))).toBe(true);
    expect(wrapper.findAll('a').some((link) => link.text().includes('Queue'))).toBe(false);
    expect(wrapper.findAll('a').some((link) => link.text().includes('Enhancement'))).toBe(false);
    // ……底部三个通用入口（补丁说明 / GitHub / 反馈）照常保留。
    expect(wrapper.findAll('a').some((link) => link.text().includes('Patch Notes'))).toBe(true);
    const repository = wrapper.findAll('a').find((link) => link.text().includes('GitHub'));
    expect(repository.attributes('href')).toBe('https://github.com/azhu949/MWICombatSimulator');
    expect(wrapper.text()).toContain('v1.0.0');
    expect(wrapper.text()).toContain('Feedback');
  });

  it('defaults to the simulation group on a hidden route and toggles support', async () => {
    // /patch-notes 无 navGroup（navHidden）：watch immediate 不会补入任何组，展开状态只可能来自初值——
    // 这是唯一能区分「初值 ref(['simulation'])」与「watch 按路由补入」的时序。真实场景：以
    // #/patch-notes 深链打开或在该页刷新；首个渲染早于路由懒加载完成时同理。回归意义：把初值改为
    // ref([]) 后，本用例失败（Home 消失）而其余用例仍通过。
    const { wrapper } = await mountSidebarAt('/patch-notes');

    expect(wrapper.findAll('a').some((link) => link.text().includes('Home'))).toBe(true);
    expect(wrapper.findAll('a').some((link) => link.text().includes('Queue'))).toBe(false);

    // 组标题是 AccordionTrigger（渲染为 button）：点击展开出现 Queue 链接，
    // 再点收起后 content 卸载、Queue 链接消失（reka 双向 toggle）。
    const supportTrigger = wrapper.findAll('button').find((button) => button.text().includes('Support'));
    expect(supportTrigger).toBeTruthy();

    await supportTrigger.trigger('click');
    await nextTick();
    expect(wrapper.findAll('a').some((link) => link.text().includes('Queue'))).toBe(true);

    await supportTrigger.trigger('click');
    await nextTick();
    expect(wrapper.findAll('a').some((link) => link.text().includes('Queue'))).toBe(false);
  });

  it('tracks the active group across navigation and respects manual collapse within it', async () => {
    // 真实启动顺序（main.js）：同步 mount 后，router install 才发起首次导航，且路由全部懒加载。
    // 不预导航、不 await isReady，锁死 mount 先于导航完成时序下的分组自动展开。
    const router = createTestRouter();
    const wrapper = mountSidebar(router);

    await router.push('/queue');
    await flushPromises();

    const queueLink = wrapper.findAll('a').find((link) => link.text().includes('Queue'));
    expect(queueLink.classes()).toContain('bg-sidebar-accent');

    // 无特判统一语义：watch 源是当前路由分组。同组内导航分组值不变，手动收起不弹开；
    // 跨组后切回才重新并入展开。用户手动收起动作本身不触发 watch。
    const findTrigger = (label) => wrapper.findAll('button').find((button) => button.text().includes(label));
    expect(findTrigger('Support').attributes('aria-current')).toBe('true');
    expect(findTrigger('Simulation').attributes('aria-current')).toBeUndefined();
    await findTrigger('Support').trigger('click');
    await nextTick();
    expect(wrapper.findAll('a').some((link) => link.text().includes('Queue'))).toBe(false);
    expect(findTrigger('Support').attributes('aria-current')).toBe('true');

    // 同组另一路由（/multi-results 同属 support）：不弹开。
    await router.push('/multi-results');
    await flushPromises();
    expect(wrapper.findAll('a').some((link) => link.text().includes('Multi-round'))).toBe(false);

    // 跨组经 simulation 再切回 support：重新展开。
    await router.push('/home');
    await flushPromises();
    expect(findTrigger('Simulation').attributes('aria-current')).toBe('true');
    expect(findTrigger('Support').attributes('aria-current')).toBeUndefined();
    await router.push('/multi-results');
    await flushPromises();
    expect(wrapper.findAll('a').some((link) => link.text().includes('Multi-round'))).toBe(true);
    await router.push('/enhancement');
    await flushPromises();

    expect(wrapper.findAll('a').some((link) => link.text().includes('Enhancement'))).toBe(true);
  });

  it('marks the active route in the collapsed icon list', async () => {
    // SidebarProvider setup 从 localStorage（'mwi.ui.sidebar.v1' = 'collapsed'）恢复折叠态；
    // 折叠分支无文字，用 title 定位链接。
    localStorage.setItem('mwi.ui.sidebar.v1', 'collapsed');
    const { wrapper } = await mountSidebarAt('/queue');

    const queueLink = wrapper.findAll('a').find((link) => String(link.attributes('title')).includes('Queue'));
    expect(queueLink).toBeTruthy();
    expect(queueLink.classes()).toContain('bg-sidebar-accent');
    expect(queueLink.classes()).toContain('text-sidebar-accent-foreground');
  });

  it('caps the unread count, opens a preview and navigates directly once read', async () => {
    const sidebarProps = reactive({
      unreadPatchNotesCount: 3,
      patchNotesLabel: 'Patch Notes, 3 unread versions',
    });
    const { router, wrapper } = await mountSidebarAt('/home', sidebarProps);

    const patchNotesLink = wrapper.findAll('a').find((link) => link.find('.sidebar-unread-badge').exists());
    expect(patchNotesLink).toBeTruthy();
    expect(patchNotesLink.attributes('aria-label')).toBe('Patch Notes, 3 unread versions');
    expect(patchNotesLink.find('.sidebar-unread-indicator').exists()).toBe(true);
    expect(patchNotesLink.find('.sidebar-unread-badge').text()).toBe('3');

    await patchNotesLink.trigger('click');
    await flushPromises();

    expect(router.currentRoute.value.name).toBe('home');
    expect(wrapper.findComponent(AppSidebar).emitted('open-patch-notes')).toHaveLength(1);

    sidebarProps.unreadPatchNotesCount = 120;
    await nextTick();
    expect(patchNotesLink.get('.sidebar-unread-badge').text()).toBe('99+');

    delete sidebarProps.unreadPatchNotesCount;
    delete sidebarProps.patchNotesLabel;
    await nextTick();
    expect(patchNotesLink.find('.sidebar-unread-badge').exists()).toBe(false);
    expect(patchNotesLink.attributes('aria-label')).toBe('Patch Notes');
    await patchNotesLink.trigger('click');
    await flushPromises();
    expect(router.currentRoute.value.name).toBe('patch-notes');
    expect(patchNotesLink.classes()).toContain('sidebar-action-active');
  });

  it('persists desktop sidebar collapse state', async () => {
    const wrapper = mount(
      defineComponent({
        components: { SidebarProvider, SidebarTrigger },
        template: '<SidebarProvider><SidebarTrigger /></SidebarProvider>',
      }),
    );

    await wrapper.get('button').trigger('click');
    expect(localStorage.getItem('mwi.ui.sidebar.v1')).toBe('collapsed');
    expect(wrapper.get('button').attributes('aria-label')).toBe('Expand navigation');
  });

  it('closes the mobile sidebar when the viewport crosses into desktop', async () => {
    let mediaListener;
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = () => ({
      matches: false,
      addEventListener: (_event, listener) => {
        mediaListener = listener;
      },
      removeEventListener: () => {},
    });

    const wrapper = mount(
      defineComponent({
        components: { Sidebar, SidebarProvider, SidebarTrigger },
        template:
          '<SidebarProvider><SidebarTrigger mobile /><Sidebar><span>Navigation</span></Sidebar></SidebarProvider>',
      }),
      { attachTo: document.body },
    );

    await wrapper.get('button').trigger('click');
    await flushPromises();
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();

    mediaListener({ matches: true });
    await flushPromises();
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();

    wrapper.unmount();
    window.matchMedia = originalMatchMedia;
  });

  it('shows the locked party, gates queue runs and opens mobile actions', async () => {
    const wrapper = mount(CombatCommandBar, {
      props: {
        hasBaseline: true,
        itemCount: 1,
        queueActionsDisabled: false,
        partySummaryText: 'Alice / Bob',
      },
      attachTo: document.body,
    });

    expect(wrapper.text()).toContain('Locked party');
    expect(wrapper.text()).toContain('Alice / Bob');
    const runButtons = wrapper.findAll('button').filter((button) => button.text().includes('Run Queue'));
    expect(runButtons.length).toBe(2);
    expect(runButtons.every((button) => button.attributes('disabled') === undefined)).toBe(true);
    await runButtons[0].trigger('click');
    expect(wrapper.emitted('run-queue')).toHaveLength(1);
    for (const blocked of [
      { queueActionsDisabled: true },
      { hasBaseline: false },
      { itemCount: 0 },
      { partyMismatch: true },
    ]) {
      await wrapper.setProps({
        queueActionsDisabled: false,
        hasBaseline: true,
        itemCount: 1,
        partyMismatch: false,
        ...blocked,
      });
      expect(
        runButtons.every((button) => button.element.disabled),
        JSON.stringify(blocked),
      ).toBe(true);
    }
    await wrapper.setProps({ partyMismatch: false });
    await wrapper.get('button[aria-label="More actions"]').trigger('click');
    await flushPromises();
    expect(document.body.textContent).toContain('Set Baseline');
    expect(document.body.textContent).toContain('Clear Queue');
    wrapper.unmount();
  });

  it('switches the Home simulation action from start to stop', async () => {
    const wrapper = mount(CombatCommandBar, {
      props: { showSimulationActions: true, simulationRunning: false },
    });

    await wrapper.get('button').trigger('click');
    expect(wrapper.emitted('start-simulation')).toHaveLength(1);

    await wrapper.setProps({ simulationRunning: true });
    const stopButton = wrapper.findAll('button').find((button) => button.text().includes('Stop'));
    expect(stopButton).toBeTruthy();
    await stopButton.trigger('click');
    expect(wrapper.emitted('stop-simulation')).toHaveLength(1);
  });

  it('only handles player keyboard selection on the player control itself', () => {
    const wrapper = mount(PlayerCardsStrip, {
      props: { players: [{ id: 'player-1', name: 'Player One', selected: true }] },
    });
    const playerControl = wrapper.get('[role="button"]');
    const nameInput = playerControl.findAll('input')[0];
    const inputSpace = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });

    expect(nameInput.element.dispatchEvent(inputSpace)).toBe(true);
    expect(inputSpace.defaultPrevented).toBe(false);
    expect(wrapper.emitted('select-player')).toBeUndefined();

    const controlSpace = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    expect(playerControl.element.dispatchEvent(controlSpace)).toBe(false);
    expect(controlSpace.defaultPrevented).toBe(true);
    expect(wrapper.emitted('select-player')).toEqual([['player-1']]);
  });

  it('marks incomplete sections in the tooltip and details only when present', async () => {
    const room = { roomHrid: '/house_rooms/kitchen', level: 1, value: 0 };
    const score = (houseRoom) => ({
      ...assetScoreSnapshot,
      items: { ...assetScoreSnapshot.items, houseRooms: [houseRoom] },
    });
    const wrapper = mountPlayerCardsStrip(score({ ...room, incomplete: true }));
    try {
      const badge = wrapper.get('span[title]');
      const warning = 'Incomplete (counted as 0): House';
      expect(badge.attributes('title').split('\n')[0]).toBe(warning);
      await badge.trigger('click');
      const details = document.body.querySelector(assetScorePanelSelector + ' pre');
      expect(details.textContent.split('\n')[1]).toBe(warning);
      await wrapper.setProps({
        players: [{ id: 'player-1', name: 'Player One', selected: true, assetScore: score(room) }],
      });
      expect(wrapper.get('span[title]').attributes('title')).not.toContain('Incomplete');
      await wrapper.get('span[title]').trigger('click');
      expect(document.body.querySelector(assetScorePanelSelector + ' pre').textContent).not.toContain('Incomplete');
    } finally {
      wrapper.unmount();
    }
  });

  it('hides missing scores and closes details when the snapshot is cleared or the player replaced', async () => {
    const assetScore = assetScoreSnapshot;
    // props 是浅响应的：原地变更须经 reactive 数组才能触发组件内的 watch
    // （真实链路中 players 来自 Pinia store，本身就是深响应对象）。
    const players = reactive([{ id: 'player-1', name: 'Player One', selected: true, assetScore: null }]);
    const wrapper = mount(PlayerCardsStrip, { props: { players } });
    const panelSelector = assetScorePanelSelector;

    expect(wrapper.find('input[aria-label="Player"]').exists()).toBe(true);
    expect(wrapper.find('span[title]').exists()).toBe(false);
    expect(wrapper.find('[aria-label="Gear Score"]').exists()).toBe(false);
    players[0].assetScore = assetScore;
    await nextTick();

    // 面板打开后，store 重算写回「新的 assetScore 对象」（同一玩家引用）不应误关。
    await wrapper.get('span[title]').trigger('click');
    expect(document.body.querySelector(panelSelector)).toBeTruthy();
    players[0].assetScore = { ...assetScore, totalGold: 2_000_000 };
    await nextTick();
    expect(document.body.querySelector(panelSelector)).toBeTruthy();

    // 路径①：快照被原地置 null（行情不可用时签名不一致重算且无可算数据）→ 自动关闭。
    players[0].assetScore = null;
    await nextTick();
    expect(document.body.querySelector(panelSelector)).toBeNull();
    expect(wrapper.find('span[title]').exists()).toBe(false);

    // 路径②：玩家对象被整体替换（导入/清空配置重建对象）→ 引用失配，自动关闭。
    players[0].assetScore = assetScore;
    await nextTick();
    await wrapper.get('span[title]').trigger('click');
    expect(document.body.querySelector(panelSelector)).toBeTruthy();
    await wrapper.setProps({ players: [{ id: 'player-1', name: 'Player Two', selected: true, assetScore }] });
    expect(document.body.querySelector(panelSelector)).toBeNull();

    wrapper.unmount();
  });

  it('closes asset score details via the badge, close button, Escape, and outside clicks', async () => {
    const wrapper = mountPlayerCardsStrip(assetScoreSnapshot);
    const badge = wrapper.get('span[title]');
    const openPanel = async () => {
      await badge.trigger('click');
      expect(document.body.querySelector(assetScorePanelSelector)).toBeTruthy();
    };

    await openPanel();
    await badge.trigger('click');
    expect(document.body.querySelector(assetScorePanelSelector)).toBeNull();

    // ✕ 关闭按钮。
    await openPanel();
    document.body.querySelector(`${assetScorePanelSelector} button[aria-label="Close"]`).click();
    await nextTick();
    expect(document.body.querySelector(assetScorePanelSelector)).toBeNull();

    // Esc 全局关闭。
    await openPanel();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await nextTick();
    expect(document.body.querySelector(assetScorePanelSelector)).toBeNull();

    // 点击面板/徽章之外关闭（两者均已 @click.stop，不会误关）。
    await openPanel();
    document.body.click();
    await nextTick();
    expect(document.body.querySelector(assetScorePanelSelector)).toBeNull();

    wrapper.unmount();
  });

  it('switches the asset score details panel to another player when their badge is clicked', async () => {
    const wrapper = mount(PlayerCardsStrip, {
      props: {
        players: [
          { id: 'player-1', name: 'Player One', selected: true, assetScore: assetScoreSnapshot },
          { id: 'player-2', name: 'Player Two', selected: false, assetScore: assetScoreSnapshot },
        ],
      },
    });
    const badges = wrapper.findAll('span[title]');
    expect(badges).toHaveLength(2);

    await badges[0].trigger('click');
    const firstPanel = document.body.querySelector(assetScorePanelSelector);
    expect(firstPanel).toBeTruthy();
    expect(firstPanel.textContent).toContain('Player One');

    // 面板开着时点击另一玩家徽章：切换明细对象而非关闭（toggle 的第三条分支）。
    await badges[1].trigger('click');
    const panel = document.body.querySelector(assetScorePanelSelector);
    expect(panel).toBeTruthy();
    expect(panel.textContent).toContain('Player Two');
    expect(panel.textContent).not.toContain('Player One');

    wrapper.unmount();
  });

  it('shows clipboard success and failure feedback and restores the copy label after each attempt', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('clipboard denied'));
    const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const wrapper = mountPlayerCardsStrip(assetScoreSnapshot);
    try {
      await wrapper.get('span[title]').trigger('click');
      await flushPromises();
      const panel = document.body.querySelector(assetScorePanelSelector);
      const details = panel.querySelector('pre').textContent;
      expect(details).toContain('Total');
      const copyButton = Array.from(panel.querySelectorAll('button')).find(
        (button) => button.textContent.trim() === 'Copy',
      );
      vi.useFakeTimers();
      for (const label of ['Copied', 'Copy failed']) {
        copyButton.click();
        await vi.advanceTimersByTimeAsync(0);
        expect(writeText).toHaveBeenLastCalledWith(details);
        expect(copyButton.textContent.trim()).toBe(label);
        await vi.advanceTimersByTimeAsync(1600);
        await nextTick();
        expect(copyButton.textContent.trim()).toBe('Copy');
      }
      expect(writeText).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
      wrapper.unmount();
      if (previous) Object.defineProperty(navigator, 'clipboard', previous);
      else delete navigator.clipboard;
    }
  });
});

describe('ImportScriptChannelDialog', () => {
  const SITE_SCRIPT_URL = 'https://mwi.example/userscript/mwi-main-site-import.user.js';

  const channels = [
    { key: IMPORT_SCRIPT_CHANNEL_SITE, url: SITE_SCRIPT_URL },
    { key: IMPORT_SCRIPT_CHANNEL_GREASYFORK, url: GREASYFORK_MAIN_SITE_IMPORT_SCRIPT_URL },
  ];

  beforeAll(async () => {
    localStorage.setItem('i18nextLng', 'en');
    await initI18n();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  function mountDialog(props = {}) {
    return mount(ImportScriptChannelDialog, {
      props: {
        open: true,
        status: IMPORT_SCRIPT_STATUS_OUTDATED,
        installedVersion: '0.1.40',
        expectedVersion: '0.1.51',
        channels,
        ...props,
      },
      attachTo: document.body,
    });
  }

  function getDialog() {
    return document.body.querySelector('[role="dialog"]');
  }

  it('shows both download channels with version context and opens the selected channel safely', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null);
    const wrapper = mountDialog();
    await flushPromises();

    const dialog = getDialog();
    expect(dialog).toBeTruthy();
    expect(dialog.textContent).toContain('Update Import Script');
    expect(dialog.textContent).toContain('Installed v0.1.40, latest is v0.1.51');

    const siteChannel = dialog.querySelector('[data-import-script-channel="site"]');
    expect(siteChannel).toBeTruthy();
    expect(siteChannel.textContent).toContain('Site download (recommended)');
    expect(siteChannel.textContent).toContain('mwi.example');

    const greasyforkChannel = dialog.querySelector('[data-import-script-channel="greasyfork"]');
    expect(greasyforkChannel).toBeTruthy();
    expect(greasyforkChannel.textContent).toContain('GreasyFork (overseas)');
    expect(greasyforkChannel.textContent).toContain('greasyfork.org');

    greasyforkChannel.click();
    expect(openSpy).toHaveBeenCalledWith(GREASYFORK_MAIN_SITE_IMPORT_SCRIPT_URL, '_blank', 'noopener,noreferrer');
    expect(wrapper.emitted('close')).toHaveLength(1);

    wrapper.unmount();
  });

  it('describes legacy scripts without pretending to know the installed version', async () => {
    const wrapper = mountDialog({ status: IMPORT_SCRIPT_STATUS_LEGACY, installedVersion: '' });
    await flushPromises();

    const dialog = getDialog();
    expect(dialog.textContent).toContain('legacy import script');
    expect(dialog.textContent).not.toContain('Installed v?');
    expect(dialog.textContent).toContain('v0.1.51');

    wrapper.unmount();
  });
});
