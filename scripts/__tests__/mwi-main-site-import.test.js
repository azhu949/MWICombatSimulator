import { readFileSync } from 'node:fs';
import viewLoadoutFixture from '../../src/services/__tests__/fixtures/blackSheep3ViewLoadout.json';
import { runInNewContext } from 'node:vm';
import { JSDOM } from 'jsdom';
import { describe, expect, it, vi } from 'vitest';
import { importSoloConfig } from '../../src/services/importExportMapper.js';
import { createEmptyPlayerConfig } from '../../src/services/playerMapper.js';

const scriptSource = readFileSync(new URL('../mwi-main-site-import.user.js', import.meta.url), 'utf8');

// 从 @version 元数据动态提取版本号，避免发版时硬编码断言失步。
// ^ 锚定行首 + m 标志：只匹配元数据块中的 @version 行，避免误匹配脚本正文
// 中可能出现的 // @version 注释。
const scriptVersionMatch = scriptSource.match(/^\/\/\s*@version\s+(\S+)/m);
const scriptVersion = scriptVersionMatch?.[1] || '';

function loadScriptTestApi({ console: consoleStub = console, mainSiteMode = false } = {}) {
  const gmStore = new Map();
  const sandboxWindow = {
    location: {
      hostname: 'example.test',
      origin: 'https://example.test',
      search: '',
    },
    localStorage: {
      getItem() {
        return null;
      },
    },
  };
  const pageWindow = {
    // fetchSyntheticMarketItemValues（#16）改用 pageWindow.AbortController 取页面
    // realm 的信号源：注入宿主实现模拟「页面提供 AbortController」的真实主站形态，
    // 使超时中止用例（options.signal.addEventListener('abort')）走 controller 非空分支。
    AbortController,
    mwi: {
      game: {
        state: {
          character: {
            id: 101,
            name: 'Current Player',
          },
        },
      },
    },
  };
  if (mainSiteMode) {
    // N2 端到端装置（2026-08-31）：桥接安装需要 WebSocket 构造器；请求轮询的
    // setInterval 换成可手动驱动的收集器（不跑真实定时器，测试直接调用回调）。
    // 注意 hostname 保持 example.test，避免脚本尾部自动 init 连带执行 DOM 相关初始化。
    pageWindow.WebSocket = function StubWebSocket() {};
    sandboxWindow.__pollCallbacks = [];
    sandboxWindow.setInterval = (callback) => {
      sandboxWindow.__pollCallbacks.push(callback);
      return sandboxWindow.__pollCallbacks.length;
    };
    sandboxWindow.clearInterval = () => {};
  }
  const marker = '  installDebugInterface();';
  const exposedSource = scriptSource.replace(
    marker,
    `    globalThis.__mwiImportTestApi = {
        hasStructuredPartyInfoFieldHints,
        getFreshRecentPartyMessages,
        getStructuredPartyInfoSources,
        rememberRecentPartyMessage,
        getGameStatePartyInfoSources,
        resolveTeamMemberNamesFromGameState,
        resolveTeamMemberNamesFromRecentPartyMessages,
        selectAutoDetectedTeamRoster,
        captureCurrentCharacterState,
        hasCurrentCharacterSnapshot,
        buildCurrentCharacterPayload,
        buildCurrentMainSiteResponse,
        readCharacterNameCandidate,
        instrumentMainSiteSocket,
        isTrustedBridgeMessageSource,
        isTrustedBridgeMessageEvent,
        extractSharedProfileCharacterId,
        extractSharedProfileName,
        isLikelyProfileDialog,
        pickBestProfileDialogCandidate,
        resolveProfileCopyMountAction,
        resolveProfileDialogScanGate,
        mainSiteState,
        RECENT_PARTY_MESSAGE_MAX_AGE_MS,
        buildProfileExportPayload,
        describeMarketItemValuesStatus,
        convertMarketDataToItemValues,
        getMergedMarketItemValues,
        getMarketplaceApiUrl,
        fetchSyntheticMarketItemValues,
        isMainSiteHostname,
        readStoredMarketItemValues,
        mergeStoredMarketItemValues,
        createLzStringDecompressor,
        initMainSiteBridge,
        buildCachedProfilePayload,
        persistProfileCacheEntry,
        buildViewLoadoutResponse,
        buildCurrentCombatResponse,
        buildTeamMemberResponse,
        VIEW_LOADOUT_MAX_AGE_MS,
        buildTeamImportFeedbackText,
        buildSingleImportFeedbackText,
        describeLabyrinthUpgradesStatus,
        mergeLabyrinthUpgradesImportSummary,
        formatTeamImportSummary,
        renderImportStatusText,
    };

${marker}`,
  );

  if (exposedSource === scriptSource) {
    throw new Error(
      `Failed to inject the test API: marker ${JSON.stringify(marker)} was not found in mwi-main-site-import.user.js. ` +
        'Update the marker if the call site or its indentation changed.',
    );
  }

  const context = {
    console: consoleStub,
    // resolveUiLanguage 会读取 document.documentElement.lang；主站页面脚本默认 zh。
    document: {
      documentElement: {
        lang: 'zh',
      },
    },
    GM_listValues() {
      return [...gmStore.keys()];
    },
    GM_deleteValue(key) {
      gmStore.delete(key);
    },
    GM_addValueChangeListener() {
      return 1;
    },
    GM_getValue(key, fallbackValue) {
      return gmStore.has(key) ? gmStore.get(key) : fallbackValue;
    },
    GM_removeValueChangeListener() {},
    GM_setValue(key, value) {
      gmStore.set(key, value);
    },
    unsafeWindow: pageWindow,
    URLSearchParams,
    // vm 沙箱默认无宿主定时器全局：fetchSyntheticMarketItemValues 的 15s 超时定时器
    //（N5）依赖 setTimeout/clearTimeout，注入宿主实现（fake timers 生效时为 fake 版本）。
    // AbortController 自 #16 起经 pageWindow.AbortController 注入（页面 realm 信号源，
    // 见上方 pageWindow mock），vm 层不再需要。
    setTimeout,
    clearTimeout,
    window: sandboxWindow,
  };

  runInNewContext(exposedSource, context);

  return {
    api: context.__mwiImportTestApi,
    console: consoleStub,
    gmStore,
    pageWindow,
    sandboxWindow,
  };
}

function createPartyInfo(names = ['Current Player', 'Party Member']) {
  const partySlotMap = {};
  const sharableCharacterMap = {};

  names.forEach((name, index) => {
    const characterId = index === 0 ? 101 : 101 + index;
    partySlotMap[String(index + 1)] = {
      characterID: characterId,
      id: index + 1,
      isLeader: index === 0,
    };
    sharableCharacterMap[String(characterId)] = { name };
  });

  return {
    partySlotMap,
    sharableCharacterMap,
  };
}

function createSocketHarness(api) {
  const handlers = {};
  api.instrumentMainSiteSocket({
    addEventListener(type, handler) {
      handlers[type] = handler;
    },
  });
  return {
    dispatch(message) {
      handlers.message({ data: JSON.stringify(message) });
    },
  };
}

describe('mwi main-site import userscript', () => {
  it('captures enhancement-related current-character snapshot fields', () => {
    expect(scriptSource).toContain("'communityBuffs'");
    expect(scriptSource).toContain("'communityActionTypeBuffsMap'");
    expect(scriptSource).toContain("'achievementActionTypeBuffsMap'");
    expect(scriptSource).toContain("type === 'skills_updated'");
    expect(scriptSource).toContain("type === 'items_updated'");
    expect(scriptSource).toContain("type === 'house_rooms_updated'");
    expect(scriptSource).toContain("type === 'achievements_updated'");
    expect(scriptSource).toContain("type === 'community_buffs_updated'");
    expect(scriptSource).toContain("'characterGuildBuffMap'");
    expect(scriptSource).toContain("'guildBuildingLevelMap'");
    expect(scriptSource).toContain("type === 'guild_buffs_updated'");
    expect(scriptSource).toContain("type === 'guild_updated'");
    expect(scriptSource).toContain("if (reset || type === 'guild_buffs_updated')");
    expect(scriptSource).toContain("nextFields.characterGuildBuffMap = hasOwnKey(message, 'characterGuildBuffMap')");
    expect(scriptSource).toContain("if (reset || type === 'guild_updated')");
    expect(scriptSource).toContain("nextFields.guildBuildingLevelMap = hasOwnKey(message, 'guildBuildingLevelMap')");
    expect(scriptSource).toContain("'houseActionTypeBuffsMap'");
    expect(scriptSource).toContain("'personalActionTypeBuffsMap'");
    expect(scriptSource).toContain("'mooPassActionTypeBuffsMap'");
    expect(scriptSource).toContain("type === 'personal_buffs_updated'");
    expect(scriptSource).toContain("type === 'moo_pass_buffs_updated'");
    expect(scriptSource).toContain('captureCurrentCharacterDataUpdate(parsed);');
  });

  it('targets the current character for enhancement and skilling imports', () => {
    expect(scriptSource).toContain('data-tm-import-anchor="enhancement-actions"');
    expect(scriptSource).toContain("normalizedImportMode === 'player' ? 'auto' : 'active-player'");
    expect(scriptSource).toContain("importTarget: 'enhancement'");
    expect(scriptSource).toContain("enhancementButton: '导入角色强化配置'");
    expect(scriptSource).toContain('data-tm-import-anchor="skilling-actions"');
    expect(scriptSource).toContain('data-tm-import-reference="skilling-refresh"');
    expect(scriptSource).toContain("importTarget: 'skilling'");
    expect(scriptSource).toContain("skillingButton: '导入生活技能快照'");
    expect(scriptVersion).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('accepts bridge responses only from the sandbox or page window on the same origin', () => {
    const { api, pageWindow, sandboxWindow } = loadScriptTestApi();

    expect(api.isTrustedBridgeMessageEvent({ source: sandboxWindow, origin: sandboxWindow.location.origin })).toBe(
      true,
    );
    expect(api.isTrustedBridgeMessageEvent({ source: pageWindow, origin: sandboxWindow.location.origin })).toBe(true);
    expect(api.isTrustedBridgeMessageEvent({ source: {}, origin: sandboxWindow.location.origin })).toBe(false);
    expect(api.isTrustedBridgeMessageEvent({ source: pageWindow, origin: 'https://attacker.example' })).toBe(false);
    expect(scriptSource).toMatch(/pageWindow\.postMessage\(\s*\{[\s\S]*?channel:\s*APP_BRIDGE_CHANNEL,?/);
  });

  it('pre-filters websocket messages before structurally scanning nested party payloads', () => {
    const { api, gmStore } = loadScriptTestApi();
    const partyInfo = createPartyInfo();
    const partyMessage = {
      type: 'party_updated',
      envelope: {
        nestedPartyState: partyInfo,
      },
    };

    expect(api.hasStructuredPartyInfoFieldHints(JSON.stringify({ type: 'combat_tick', payload: { damage: 12 } }))).toBe(
      false,
    );
    expect(api.hasStructuredPartyInfoFieldHints(JSON.stringify(partyMessage))).toBe(true);
    expect(api.getStructuredPartyInfoSources(partyMessage).map((entry) => entry.path)).toEqual([
      'envelope.nestedPartyState',
    ]);

    const listeners = new Map();
    const socket = {
      addEventListener(type, listener) {
        listeners.set(type, listener);
      },
    };
    api.instrumentMainSiteSocket(socket);
    listeners.get('message')({
      data: JSON.stringify({ type: 'combat_tick', payload: { damage: 12 } }),
    });
    expect(api.mainSiteState.recentPartyMessages).toHaveLength(0);

    listeners.get('message')({ data: JSON.stringify(partyMessage) });
    expect(api.mainSiteState.recentPartyMessages).toHaveLength(1);

    const cachedRoster = {
      exact: {
        'current player|42|/actions/combat/test|1': {
          characterNames: ['Current Player', 'Party Member'],
          updatedAt: 1_000_000,
        },
      },
      loose: {},
    };
    api.mainSiteState.currentCharacterName = 'Current Player';
    gmStore.set('mwi.tm.import.teamRosterCache.v1', cachedRoster);

    // 关闭最后一个套接字只能丢弃内存中的名单：重连会关闭所有套接字，
    // 因此持久化缓存必须保留下来，才能保证队伍导入完好无损。
    listeners.get('close')();
    expect(api.mainSiteState.recentPartyMessages).toHaveLength(0);
    expect(gmStore.get('mwi.tm.import.teamRosterCache.v1')).toEqual(cachedRoster);
  });

  it('invalidates old websocket rosters on an empty party snapshot and after the TTL', () => {
    const { api, gmStore } = loadScriptTestApi();
    const receivedAt = 1_000_000;

    api.mainSiteState.currentCharacterName = 'Current Player';
    gmStore.set('mwi.tm.import.teamRosterCache.v1', {
      exact: {
        'current player|42|/actions/combat/test|1': {
          characterNames: ['Current Player', 'Party Member'],
          updatedAt: receivedAt,
        },
      },
      loose: {
        'current player|/actions/combat/test|1': {
          characterNames: ['Current Player', 'Party Member'],
          updatedAt: receivedAt,
        },
      },
    });

    api.rememberRecentPartyMessage({ payload: createPartyInfo() }, receivedAt);
    expect(api.resolveTeamMemberNamesFromRecentPartyMessages(receivedAt).names).toEqual([
      'Current Player',
      'Party Member',
    ]);

    api.rememberRecentPartyMessage(
      {
        payload: {
          partySlotMap: {},
          sharableCharacterMap: {},
        },
      },
      receivedAt + 1,
    );
    expect(api.resolveTeamMemberNamesFromRecentPartyMessages(receivedAt + 1).names).toEqual([]);
    expect(gmStore.get('mwi.tm.import.teamRosterCache.v1')).toEqual({ exact: {}, loose: {} });

    api.rememberRecentPartyMessage({ payload: createPartyInfo() }, receivedAt + 2);
    const expiredAt = receivedAt + 2 + api.RECENT_PARTY_MESSAGE_MAX_AGE_MS + 1;
    expect(api.resolveTeamMemberNamesFromRecentPartyMessages(expiredAt).names).toEqual([]);
    expect(api.mainSiteState.recentPartyMessages).toHaveLength(0);
  });

  it('keeps websocket rosters ahead of cache candidates when websocket evidence unlocks fallbacks', () => {
    const { api } = loadScriptTestApi();
    const selected = api.selectAutoDetectedTeamRoster({
      allowFallbackSources: true,
      cacheMatch: {
        exactCharacterNames: ['Cached Player', 'Cached Member'],
      },
      gameStateResult: {
        partyInfoMembers: [],
        partyInfoNames: [],
      },
      wsPartyResult: {
        members: [],
        names: ['Current Player', 'Party Member'],
      },
    });

    expect(selected.source).toBe('ws-party');
    expect(selected.names).toEqual(['Current Player', 'Party Member']);
  });

  it('deduplicates direct party info and keeps the most informative debug source', () => {
    const { api, pageWindow } = loadScriptTestApi();
    const directPartyInfo = createPartyInfo();

    expect(api.getGameStatePartyInfoSources({ partyInfo: directPartyInfo })).toHaveLength(1);

    const nestedPartyInfo = createPartyInfo(['Current Player']);
    pageWindow.mwi.game.state = {
      character: {
        id: 101,
        name: 'Current Player',
      },
      nested: {
        currentParty: nestedPartyInfo,
      },
      partyInfo: {},
    };

    const result = api.resolveTeamMemberNamesFromGameState();
    expect(result.partyInfoMemberCount).toBe(1);
    expect(Object.keys(result.partyInfo.partySlotMap)).toHaveLength(1);
  });

  it('keeps pure-number character names in team roster resolution', () => {
    const { api, pageWindow } = loadScriptTestApi();
    // 数字名队友（id 102，非当前角色）没有 isCurrentById 回退保护：
    // 名字被当作「不像角色名」过滤时会直接从名单消失。
    pageWindow.mwi.game.state = {
      character: {
        id: 101,
        name: 'Alice',
      },
      partyInfo: createPartyInfo(['Alice', '123456']),
    };

    const result = api.resolveTeamMemberNamesFromGameState();
    expect(result.partyInfoNames).toEqual(['Alice', '123456']);
    expect(result.partyInfoMembers.map((member) => member.characterId)).toEqual([101, 102]);
  });

  it('builds a main-site current-character response for a pure-number character name', () => {
    const { api } = loadScriptTestApi();
    const message = {
      type: 'init_character_data',
      character: { id: 101, name: '123456' },
      characterSkills: [{ skillHrid: '/skills/melee', level: 42 }],
      characterItems: [{ itemHrid: '/items/basic_sword', count: 1 }],
      combatUnit: {},
      actionTypeFoodSlotsMap: { food: {} },
      actionTypeDrinkSlotsMap: { drink: {} },
    };
    api.captureCurrentCharacterState(JSON.parse(JSON.stringify(message)));

    expect(api.hasCurrentCharacterSnapshot()).toBe(true);
    const response = api.buildCurrentMainSiteResponse('numeric-name-request');
    expect(response.ok).toBe(true);
    expect(response.format).toBe('main-site-current-character');
    expect(response.characterName).toBe('123456');
    expect(response.payload?.character?.name).toBe('123456');
    expect(api.readCharacterNameCandidate({ name: '123456' })).toBe('123456');
    expect(api.readCharacterNameCandidate({ name: 'Hero' })).toBe('Hero');
  });

  it('rejects non-name noise samples while keeping pure-number character names legal', () => {
    const { api, pageWindow } = loadScriptTestApi();
    pageWindow.mwi.game.state = {
      character: { id: 101, name: 'Alice' },
    };

    // 删除纯数字排斥后，剩余过滤器是结构噪声的唯一名字级防线：逐类回归拦截能力。
    expect(api.readCharacterNameCandidate({ name: '' })).toBe('');
    expect(api.readCharacterNameCandidate({ name: '   ' })).toBe('');
    expect(api.readCharacterNameCandidate({ name: '/actions/combat' })).toBe('');
    expect(api.readCharacterNameCandidate({ name: '2024-05-06T07:08:09Z' })).toBe('');
    expect(api.readCharacterNameCandidate({ name: '2024-05-06T07:08:09.123Z' })).toBe('');
    expect(api.readCharacterNameCandidate({ name: '{"count":3}' })).toBe('');
    expect(api.readCharacterNameCandidate({ name: '[1,2]' })).toBe('');
    expect(api.readCharacterNameCandidate({ name: 'SystemChatMessage.party' })).toBe('');
    // 对照边界：裸数字名本身合法、必须放行（与上一用例正例互补）；
    // 对裸数字噪声的拦截职责已由下方队伍结构护栏接管。
    expect(api.readCharacterNameCandidate({ name: '42' })).toBe('42');

    // 噪声样本①：计数播报式单槽快照（成员 <2）不得入选名单记忆。
    api.rememberRecentPartyMessage(
      {
        payload: {
          partySlotMap: { 1: { characterID: 999, id: 1, isLeader: true } },
          sharableCharacterMap: { 999: { name: '42' } },
        },
      },
      1_000_000,
    );
    expect(api.mainSiteState.recentPartyMessages).toHaveLength(0);
    expect(api.resolveTeamMemberNamesFromRecentPartyMessages(1_000_000).names).toEqual([]);

    // 噪声样本②：双槽裸数字（当前角色不在场）——名字过滤放行，
    // 但「当前角色必须在场」护栏拒绝凭空造名单。
    api.rememberRecentPartyMessage(
      {
        payload: {
          partySlotMap: {
            1: { characterID: 901, id: 1, isLeader: true },
            2: { characterID: 902, id: 2, isLeader: false },
          },
          sharableCharacterMap: { 901: { name: '3' }, 902: { name: '7' } },
        },
      },
      1_000_001,
    );
    // 快照已入选记忆（≥2 成员护栏放行）：names 为空必须归因于解析层护栏，
    // 断言在场数防止记忆层未来收紧时用例退化为真空通过。
    expect(api.mainSiteState.recentPartyMessages).toHaveLength(1);
    expect(api.resolveTeamMemberNamesFromRecentPartyMessages(1_000_001).names).toEqual([]);

    // 噪声样本③：真实队伍结构中混入系统消息式噪声名——被剩余过滤器剔除后
    // 名单不足 2 人，不得降级成含噪声名单。
    api.rememberRecentPartyMessage(
      {
        payload: {
          partySlotMap: {
            1: { characterID: 101, id: 1, isLeader: true },
            2: { characterID: 902, id: 2, isLeader: false },
          },
          sharableCharacterMap: {
            101: { name: 'Alice' },
            902: { name: 'SystemChatMessage.combat_tick' },
          },
        },
      },
      1_000_002,
    );
    // 同上：两个噪声快照均在记忆中，names 为空归因于过滤器剔除 + 名单 <2 护栏。
    expect(api.mainSiteState.recentPartyMessages).toHaveLength(2);
    expect(api.resolveTeamMemberNamesFromRecentPartyMessages(1_000_002).names).toEqual([]);

    // 噪声样本④：同一双槽裸数字噪声从 game-state 路径进入（partyInfo 直挂游戏状态）。
    // 两条入口路径接线独立（与 WS 路径仅共享解析核心）：防止未来重构绕过
    // 其中一侧护栏时，只有 WS 侧用例报警而 game-state 侧静默放行。
    pageWindow.mwi.game.state = {
      character: { id: 101, name: 'Alice' },
      partyInfo: {
        partySlotMap: {
          1: { characterID: 901, id: 1, isLeader: true },
          2: { characterID: 902, id: 2, isLeader: false },
        },
        sharableCharacterMap: { 901: { name: '3' }, 902: { name: '7' } },
      },
    };
    const gameStateResult = api.resolveTeamMemberNamesFromGameState();
    expect(gameStateResult.partyInfoNames).toEqual([]);
    expect(gameStateResult.partyInfoMembers).toEqual([]);
  });

  it('extracts the shared character ID and name from profile variants', () => {
    const { api } = loadScriptTestApi();

    expect(api.extractSharedProfileCharacterId({ sharableCharacter: { id: 42 } })).toBe('42');
    expect(api.extractSharedProfileCharacterId({ sharableCharacter: { characterID: 43 } })).toBe('43');
    expect(api.extractSharedProfileCharacterId({ sharableCharacter: { characterId: 44 } })).toBe('44');
    expect(api.extractSharedProfileCharacterId({ characterId: 45 })).toBe('45');
    expect(api.extractSharedProfileCharacterId({ sharableCharacter: {} })).toBe('');
    expect(api.extractSharedProfileCharacterId(null)).toBe('');

    expect(api.extractSharedProfileName({ sharableCharacter: { name: '  Hero  ' } })).toBe('Hero');
    expect(api.extractSharedProfileName({ name: 'Plain Name' })).toBe('Plain Name');
    expect(api.extractSharedProfileName({ sharableCharacter: {} })).toBe('');
    expect(api.extractSharedProfileName(null)).toBe('');
  });

  it('matches normalized profile names and requires word boundaries for two-character names', () => {
    const { api } = loadScriptTestApi();
    for (const [name, textContent, expected] of [
      ['', 'Anything', false],
      ['A', 'Attack Monster', false],
      ['Mo', 'Attack', false],
      ['Mo', 'Monster Profile', false],
      ['Mo', 'Momo The Hero', false],
      ['Mo', 'Mo', true],
      ['Mo', 'Mo The Hero', true],
      ['Mo', 'Hero Mo', true],
      ['Mo', '(Mo) Hero', true],
      ['  Hero  ', 'Hero Profile', true],
      ['  Hero  ', 'hero profile', true],
      ['  Hero  ', 'Other Dialog', false],
      ['Leo', 'Leonardo Profile', true],
    ]) {
      api.mainSiteState.latestSharedProfile = { sharableCharacter: { name } };
      expect(api.isLikelyProfileDialog({ textContent }), `${name} in ${textContent}`).toBe(expected);
    }
  });

  describe('profile copy button mount decision (pure functions)', () => {
    it('picks the tablist-bearing dialog candidate first, then the largest area', () => {
      const { api } = loadScriptTestApi();
      const candidates = [
        { element: 'plain-big', area: 1000, hasTablist: false },
        { element: 'tablist-small', area: 300, hasTablist: true },
        { element: 'plain-small', area: 500, hasTablist: false },
      ];

      expect(api.pickBestProfileDialogCandidate(candidates).element).toBe('tablist-small');
      // 同组（均无 tablist）按面积降序
      expect(
        api.pickBestProfileDialogCandidate([
          { element: 'a', area: 100, hasTablist: false },
          { element: 'b', area: 300, hasTablist: false },
        ]).element,
      ).toBe('b');
      // 输入不污染：原数组保持插入序
      expect(candidates.map((entry) => entry.element)).toEqual(['plain-big', 'tablist-small', 'plain-small']);
      expect(api.pickBestProfileDialogCandidate([])).toBeNull();
      expect(api.pickBestProfileDialogCandidate(null)).toBeNull();
    });

    it('keeps a mounted button and waits for a matching profile and dialog before mounting', () => {
      const { api } = loadScriptTestApi();
      const profile = { sharableCharacter: { name: 'Hero' } };

      const dialog = { textContent: 'Hero Profile' };
      for (const [hasConnectedButton, snapshot, candidate, action] of [
        [true, profile, dialog, 'keep'],
        [false, null, null, 'skip'],
        [false, 'not-an-object', null, 'skip'],
        [false, profile, null, 'arm-cooldown'],
        [false, profile, { textContent: 'Other Dialog' }, 'arm-cooldown'],
        [false, profile, dialog, 'mount'],
      ]) {
        expect(api.resolveProfileCopyMountAction({ hasConnectedButton, profile: snapshot, dialog: candidate })).toEqual(
          { action },
        );
      }
    });

    it('lets the scan gate through after the cooldown and reports the remaining delay inside it', () => {
      const { api } = loadScriptTestApi();

      // 边界：now === until 时冷却已失效，允许扫描（G1 的 retry 恰好在此刻触发）
      expect(api.resolveProfileDialogScanGate(1000, 1000)).toEqual({ state: 'scan' });
      expect(api.resolveProfileDialogScanGate(1001, 1000)).toEqual({ state: 'scan' });

      // 冷却中：返回剩余毫秒，供调用方排程一次性兜底重试
      expect(api.resolveProfileDialogScanGate(500, 1000)).toEqual({ state: 'cooling', retryAfterMs: 500 });
    });
  });
});

describe('当前角色 characterInfo 快照合并（【一般-2】前向兼容）', () => {
  function createLabyrinthCharacterInfo(overrides = {}) {
    return {
      labyrinthCombatDamageLevel: 12,
      labyrinthAttackSpeedLevel: 3,
      labyrinthCastSpeedLevel: 2,
      labyrinthCriticalRateLevel: 4,
      labyrinthExperienceLevel: 1,
      labyrinthSkillActionSpeedLevel: 7,
      labyrinthSkillingEfficiencyLevel: 6,
      labyrinthSkillingSuccessLevel: 5,
      labyrinthSkillingDoubleProgressLevel: 2,
      ...overrides,
    };
  }

  function createInitMessage(characterInfo) {
    return {
      type: 'init_character_data',
      character: { id: 101, name: 'Snapshot Hero' },
      characterSkills: [{ skillHrid: '/skills/melee', level: 42 }],
      characterItems: [],
      combatUnit: {},
      actionTypeFoodSlotsMap: { '/action_types/combat': {} },
      actionTypeDrinkSlotsMap: { '/action_types/combat': {} },
      characterInfo,
    };
  }

  it('部分字段下发：未下发的升级等级保留在快照与导入载荷（不再被清零）', () => {
    const { api } = loadScriptTestApi();
    const harness = createSocketHarness(api);

    harness.dispatch({
      ...createInitMessage(createLabyrinthCharacterInfo()),
      combatUnit: { combatAbilities: [] },
      abilityCombatTriggersMap: {},
      consumableCombatTriggersMap: {},
    });
    expect(api.mainSiteState.currentCharacterSnapshot.characterInfo.labyrinthCombatDamageLevel).toBe(12);

    // 前向兼容假设被打破的场景：官方改为「仅下发变更字段」，只带 damage 一项。
    // 整包替换会把快照缩成 { damage } 单字段对象。
    harness.dispatch({
      type: 'character_info_updated',
      characterInfo: { labyrinthCombatDamageLevel: 3 },
    });

    expect(api.mainSiteState.currentCharacterSnapshot.characterInfo).toEqual(
      createLabyrinthCharacterInfo({ labyrinthCombatDamageLevel: 3 }),
    );

    // 连续多次部分下发（每次购买一项升级 = 一条事件）逐次累积：后到的字段不覆盖先前字段。
    harness.dispatch({ type: 'character_info_updated', characterInfo: { labyrinthExperienceLevel: 6 } });
    const payload = api.buildCurrentCharacterPayload();
    expect(payload.characterInfo).toEqual(
      createLabyrinthCharacterInfo({ labyrinthCombatDamageLevel: 3, labyrinthExperienceLevel: 6 }),
    );
    const result = importSoloConfig(JSON.stringify(payload), createEmptyPlayerConfig(1), {
      labyrinthUpgrades: { damage: 7, cast_speed: 6 },
    });

    expect(result.detectedFormat).toBe('main-site-current-character');
    expect(result.simulationSettings.labyrinthUpgrades).toEqual({
      damage: 3,
      attack_speed: 3,
      cast_speed: 2,
      critical_rate: 4,
      experience: 6,
    });
  });

  it('非对象下发（null / 字符串，「无数据」）不缩容既有快照', () => {
    const { api } = loadScriptTestApi();
    const harness = createSocketHarness(api);

    harness.dispatch(createInitMessage(createLabyrinthCharacterInfo()));
    // 解除引用型下发（null）经 clonePlainObject 归一为 {}：合并结果即既有值——「无数据」不清配置；
    // 旧实现会把快照替换成 {}（无等级可提取 → 模拟器保留现有配置），语义上等价于丢弃快照内容。
    harness.dispatch({ type: 'character_info_updated', characterInfo: null });

    const snapshotInfo = api.mainSiteState.currentCharacterSnapshot.characterInfo;
    expect(snapshotInfo.labyrinthCombatDamageLevel).toBe(12);
    expect(snapshotInfo.labyrinthExperienceLevel).toBe(1);

    // 同分支的其它非对象伪值（字符串）同样归一为 {}，不得缩容。
    harness.dispatch({ type: 'character_info_updated', characterInfo: 'no-data' });
    expect(api.mainSiteState.currentCharacterSnapshot.characterInfo.labyrinthCombatDamageLevel).toBe(12);
  });

  it('异形下发（数组）走形状防御：整包采用，且不把后续对象合进数组', () => {
    const { api } = loadScriptTestApi();
    const harness = createSocketHarness(api);

    harness.dispatch(createInitMessage(createLabyrinthCharacterInfo()));
    harness.dispatch({ type: 'character_info_updated', characterInfo: [] });
    expect(api.mainSiteState.currentCharacterSnapshot.characterInfo).toEqual([]);

    // 既有值形状异常（数组）时不合并：整包采用新对象，避免产出「数组 + 命名键」的混合形态。
    harness.dispatch({ type: 'character_info_updated', characterInfo: { labyrinthCombatDamageLevel: 3 } });
    expect(api.mainSiteState.currentCharacterSnapshot.characterInfo).toEqual({ labyrinthCombatDamageLevel: 3 });
  });

  it('合并只对 characterInfo 生效：其余字段维持整字段替换', () => {
    const { api } = loadScriptTestApi();
    const harness = createSocketHarness(api);

    harness.dispatch({ ...createInitMessage(createLabyrinthCharacterInfo()), communityBuffs: { a: 1 } });
    expect(api.mainSiteState.currentCharacterSnapshot.communityBuffs).toEqual({ a: 1 });

    harness.dispatch({ type: 'community_buffs_updated', communityBuffs: { b: 2 } });
    // 整字段替换（非合并）：旧键 a 不保留——防止未来把合并语义过度推广到全部快照字段。
    expect(api.mainSiteState.currentCharacterSnapshot.communityBuffs).toEqual({ b: 2 });
    // 该消息未下发 characterInfo：既有值保持不动。
    expect(api.mainSiteState.currentCharacterSnapshot.characterInfo.labyrinthCombatDamageLevel).toBe(12);
  });

  it('整包下发（当前协议）：合并结果与整包替换等价', () => {
    const { api } = loadScriptTestApi();
    const harness = createSocketHarness(api);

    harness.dispatch(createInitMessage(createLabyrinthCharacterInfo()));
    const nextCharacterInfo = createLabyrinthCharacterInfo({
      labyrinthCombatDamageLevel: 3,
      labyrinthSkillingDoubleProgressLevel: 9,
    });
    harness.dispatch({ type: 'character_info_updated', characterInfo: nextCharacterInfo });

    expect(api.mainSiteState.currentCharacterSnapshot.characterInfo).toEqual(nextCharacterInfo);
  });

  it('reset（换角色 / 快照重建）仍整包替换：不留上一角色的升级等级', () => {
    const { api } = loadScriptTestApi();
    const harness = createSocketHarness(api);

    harness.dispatch(createInitMessage(createLabyrinthCharacterInfo()));
    // character_updated 携带身份变更 → resetCurrentCharacterTracking 重建快照。
    harness.dispatch({
      type: 'character_updated',
      character: { id: 202, name: 'Other Hero' },
      characterInfo: { labyrinthCombatDamageLevel: 5 },
    });

    expect(api.mainSiteState.currentCharacterSnapshot.characterInfo).toEqual({ labyrinthCombatDamageLevel: 5 });
  });

  it("跳过 '__proto__' 键：下发载荷不得改写快照 characterInfo 的原型", () => {
    const { api } = loadScriptTestApi();
    const harness = createSocketHarness(api);

    harness.dispatch(createInitMessage(createLabyrinthCharacterInfo()));
    // JSON.parse 会为 "__proto__" 建立自有键（与官方 WS 载荷同路径）；合并若用普通赋值
    // 写该键会命中访问器改写目标对象原型。
    harness.dispatch(
      JSON.parse(
        '{"type":"character_info_updated","characterInfo":{"labyrinthCombatDamageLevel":3,"__proto__":{"polluted":true}}}',
      ),
    );

    const snapshotInfo = api.mainSiteState.currentCharacterSnapshot.characterInfo;
    expect(snapshotInfo.labyrinthCombatDamageLevel).toBe(3);
    expect(Object.prototype.hasOwnProperty.call(snapshotInfo, '__proto__')).toBe(false);
    expect('polluted' in snapshotInfo).toBe(false);
    // 原型未被替换：沙箱内普通对象的原型是沙箱 realm 的 Object.prototype（其自身原型为
    // null）；若被写成 { polluted: true }，其原型将是 Object.prototype（非 null）。
    expect(Object.getPrototypeOf(Object.getPrototypeOf(snapshotInfo))).toBeNull();
  });
});

describe('官方估值透传（captureMarketItemValues）', () => {
  it('全量估值替换缓存，订单簿增量仅更新目标物品和等级', () => {
    const { api } = loadScriptTestApi();
    const harness = createSocketHarness(api);

    harness.dispatch({
      type: 'market_item_values_updated',
      marketItemValues: { '/items/a': { 0: 100, 1: 120 }, '/items/b': { 0: 50 } },
    });
    const before = api.mainSiteState.marketItemValues;
    const levelsOfB = before['/items/b'];

    harness.dispatch({
      type: 'market_item_order_books_updated',
      marketItemOrderBooks: { itemHrid: '/items/a', marketValues: { 1: 250, 2: 300 } },
    });
    const after = api.mainSiteState.marketItemValues;

    // 顶层引用整体替换：N3 记忆化失效信号约定保持（数据变化后必须重建 merged）
    expect(after).not.toBe(before);
    // 目标物品：增量合并且 levels 映射为全新对象（不与上一代共享）
    expect(after['/items/a']).toEqual({ 0: 100, 1: 250, 2: 300 });
    expect(after['/items/a']).not.toBe(before['/items/a']);
    // 非目标物品：levels 映射与上一代共享引用——锁定浅拷贝实现，
    // 防无声回退为 clonePlainObject(existingByItem) 全量深克隆（2-6ms/条）。
    expect(after['/items/b']).toBe(levelsOfB);
    expect(after['/items/b']).toEqual({ 0: 50 });

    // 其他物品的增量不覆盖已有物品
    harness.dispatch({
      type: 'market_item_order_books_updated',
      marketItemOrderBooks: { itemHrid: '/items/c', marketValues: { 0: 50 } },
    });
    expect(api.mainSiteState.marketItemValues['/items/c']).toEqual({ 0: 50 });
    expect(api.mainSiteState.marketItemValues['/items/a']).toBe(after['/items/a']);

    harness.dispatch({
      type: 'market_item_values_updated',
      marketItemValues: { '/items/a': { 0: 100 }, '/items/b': { 1: 250 } },
    });
    expect(api.mainSiteState.marketItemValues).toEqual({ '/items/a': { 0: 100 }, '/items/b': { 1: 250 } });
  });

  it('缺 itemHrid 或 marketValues 的订单簿消息不破坏缓存', () => {
    const { api } = loadScriptTestApi();
    const harness = createSocketHarness(api);

    harness.dispatch({
      type: 'market_item_values_updated',
      marketItemValues: { '/items/a': { 0: 100 } },
    });
    harness.dispatch({ type: 'market_item_order_books_updated', marketItemOrderBooks: { marketValues: { 0: 1 } } });
    harness.dispatch({ type: 'market_item_order_books_updated', marketItemOrderBooks: { itemHrid: '/items/a' } });

    expect(api.mainSiteState.marketItemValues['/items/a']).toEqual({ 0: 100 });
  });

  it('marketItemOrderBooks 数组形状漂移：不破坏缓存且会话内告警一次（【一般-2】）', () => {
    // 形状防御告警经沙箱注入的 console 输出：Object.create(console) 保留全部
    // 原型方法（Node 的 console 方法不在自有属性上，spread 会得到空对象），仅替换 warn。
    const warn = vi.fn();
    const { api } = loadScriptTestApi({ console: Object.assign(Object.create(console), { warn }) });
    const harness = createSocketHarness(api);

    harness.dispatch({
      type: 'market_item_values_updated',
      marketItemValues: { '/items/a': { 0: 100 } },
    });
    // 契约漂移：字段变成数组形状时 itemHrid 取值必为空，合并不得写坏缓存；
    // F12 诊断已拆除，静默失效不可观测，故必须输出告警（高频消息下仅一次）。
    harness.dispatch({
      type: 'market_item_order_books_updated',
      marketItemOrderBooks: [{ itemHrid: '/items/a', marketValues: { 1: 250 } }],
    });
    harness.dispatch({
      type: 'market_item_order_books_updated',
      marketItemOrderBooks: [{ itemHrid: '/items/b', marketValues: { 0: 50 } }],
    });

    expect(api.mainSiteState.marketItemValues['/items/a']).toEqual({ 0: 100 });
    expect(api.mainSiteState.marketItemValues['/items/b']).toBeUndefined();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('复制角色数据时始终排除估值，保留角色和技能', () => {
    const { api } = loadScriptTestApi();
    const harness = createSocketHarness(api);

    const profile = { sharableCharacter: { name: 'A' }, characterSkills: [] };
    expect(api.buildProfileExportPayload(profile)).not.toHaveProperty('marketItemValues');
    harness.dispatch({
      type: 'market_item_values_updated',
      marketItemValues: { '/items/a': { 0: 100 } },
    });

    const payload = api.buildProfileExportPayload(profile);
    expect(payload).not.toHaveProperty('marketItemValues');
    expect(payload.sharableCharacter).toEqual({ name: 'A' });
    expect(payload.characterSkills).toEqual([]);
  });

  it('导入状态补充文案数导入载荷实际携带的官方估值物品数', () => {
    const { api } = loadScriptTestApi();

    // 模拟器页与主站不同源：本页缓存恒为空，历史无参分支会误报 0（已拆除）。
    // 现在必须传导入载荷：数载荷顶层 marketItemValues 的物品数。
    expect(
      api.describeMarketItemValuesStatus({
        marketItemValues: { '/items/a': { 0: 100 }, '/items/b': { 1: 200 }, '/items/c': { 0: 300 } },
      }),
    ).toContain('3');
    // 载荷未携带市场字段（复制粘贴产物等场景）时显示 0 个物品。
    expect(api.describeMarketItemValuesStatus({ sharableCharacter: { name: 'A' } })).toContain('0');
    // 空载荷 / 缺字段防御。
    expect(api.describeMarketItemValuesStatus({})).toContain('0');
  });

  it('convertMarketDataToItemValues：双边取中价、单边取单边、负值哨兵视为缺失', () => {
    const { api } = loadScriptTestApi();

    const converted = api.convertMarketDataToItemValues({
      '/items/dual_sided': { 0: { a: 200, b: 100 }, 1: { a: 300, b: -1 } },
      '/items/ask_only': { 0: { a: 50 } },
      '/items/empty': { 0: { a: 0, b: -1 } },
      '/items/broken': null,
    });

    expect(converted['/items/dual_sided']['0']).toBe(150);
    expect(converted['/items/dual_sided']['1']).toBe(300);
    expect(converted['/items/ask_only']['0']).toBe(50);
    expect(converted['/items/empty']).toBeUndefined();
    expect(converted['/items/broken']).toBeUndefined();
  });

  it('getMarketplaceApiUrl：www/裸域→www 端点，cn 域→cn 端点，test. 前缀→test 端点', () => {
    const { api } = loadScriptTestApi();

    expect(api.getMarketplaceApiUrl('www.milkywayidle.com')).toBe(
      'https://www.milkywayidle.com/game_data/marketplace.json',
    );
    expect(api.getMarketplaceApiUrl('milkywayidle.com')).toBe(
      'https://www.milkywayidle.com/game_data/marketplace.json',
    );
    expect(api.getMarketplaceApiUrl('milkywayidlecn.com')).toBe(
      'https://milkywayidlecn.com/game_data/marketplace.json',
    );
    expect(api.getMarketplaceApiUrl('test.milkywayidle.com')).toBe(
      'https://test.milkywayidle.com/game_data/marketplace.json',
    );
  });

  it('fetchSyntheticMarketItemValues：主站域拉取合成行情并节流', async () => {
    const consoleStub = { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { api, pageWindow } = loadScriptTestApi({ console: consoleStub });

    let fetchCount = 0;
    pageWindow.location = { hostname: 'www.milkywayidle.com' };
    pageWindow.fetch = () => {
      fetchCount += 1;
      return Promise.resolve({
        ok: true,
        text: () =>
          Promise.resolve(JSON.stringify({ marketData: { '/items/trident': { 0: { a: 240500000, b: 235000000 } } } })),
      });
    };

    await api.fetchSyntheticMarketItemValues();
    expect(fetchCount).toBe(1);
    expect(api.mainSiteState.syntheticMarketItemValues['/items/trident']['0']).toBe(237750000);

    // 6 小时节流内不重复请求
    await api.fetchSyntheticMarketItemValues();
    expect(fetchCount).toBe(1);

    // 合成值进入合并视图（桥接导入的取数源）；分享弹窗复制载荷不再携带市场数据（通道分离）
    expect(api.getMergedMarketItemValues()['/items/trident']['0']).toBe(237750000);
    const exportPayload = api.buildProfileExportPayload({ sharableCharacter: { name: 'A' } });
    expect(Object.prototype.hasOwnProperty.call(exportPayload, 'marketItemValues')).toBe(false);
  });

  it('fetchSyntheticMarketItemValues：非主站域（模拟器页）不发请求', async () => {
    const consoleStub = { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { api, pageWindow } = loadScriptTestApi({ console: consoleStub });

    pageWindow.location = { hostname: 'azhu949.github.io' };
    let fetchCount = 0;
    pageWindow.fetch = () => {
      fetchCount += 1;
      return Promise.resolve({ ok: true, text: () => Promise.resolve('{}') });
    };

    expect(api.isMainSiteHostname()).toBe(false);
    await api.fetchSyntheticMarketItemValues();
    expect(fetchCount).toBe(0);
    expect(api.mainSiteState.syntheticMarketItemValues).toEqual({});
  });

  // 官方 lz-string@1.5.0 压缩向量（plain 为 utf16/base64 的原文；原临时向量文件已内联至此，保证新克隆/CI 可复现）
  const LZ_TEST_VECTOR = {
    plain: '{"marketValuesVersion":42,"marketItemValues":{"/items/blazing_trident":{"0":912345678,"14":2500000000}}}',
    utf16: 'ᯡࡍ䄬Ԁ欥ᠥ恕Уか並㥎⦀■笠癀̀ˠঠ൘樀⁄䅘惁嬫 ⁍䰶⼠⍴ࠠ帤␣䰣琱‰œ䅀䏤#ʠ✠⍕┠嘠㘠瘠ບ綴ᗊ䶉㶒瀷樈  ',
    base64:
      'N4IgtghgTg1gpgFwGoQDYFc4GclylgSwHsA7EALgBYAmAGnGngQEkE4wUNsLQB6AtmCy8ARqggAvAiQDmAfQRQCAEzgkEPEAAYKATgCM1AMyUArADYA7AA56+yhWqmtL1y4C+noA',
  };

  it('readStoredMarketItemValues：优先 localStorageUtil，回落裸键 + LZString 解压', () => {
    const { api, pageWindow } = loadScriptTestApi();

    // localStorageUtil 路径
    pageWindow.localStorageUtil = {
      getMarketItemValues: () => ({
        marketValuesVersion: 7,
        marketItemValues: { '/items/via-util': { 0: 1 } },
      }),
    };
    expect(api.readStoredMarketItemValues().marketItemValues['/items/via-util']['0']).toBe(1);

    // 裸键兼容 UTF16 和 Base64 两种压缩形态。
    delete pageWindow.localStorageUtil;
    const { plain, utf16 } = LZ_TEST_VECTOR;
    const storageMap = new Map();
    pageWindow.localStorage = {
      getItem: (key) => storageMap.get(key) ?? null,
    };
    for (const encoded of [utf16, LZ_TEST_VECTOR.base64]) {
      storageMap.set('marketItemValues', encoded);
      expect(api.readStoredMarketItemValues()).toEqual(JSON.parse(plain));
    }
  });

  it('mergeStoredMarketItemValues：localStorage 官方估算合并进缓存且 WS 值优先', () => {
    const consoleStub = { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { api, pageWindow } = loadScriptTestApi({ console: consoleStub });

    pageWindow.localStorage = {
      getItem: (key) =>
        key === 'marketItemValues'
          ? JSON.stringify({
              marketValuesVersion: 42,
              marketItemValues: { '/items/a': { 0: 100, 1: 110 }, '/items/b': { 0: 50 } },
            })
          : null,
    };

    // WS 先捕获了 /items/a 的 1 级真实推送
    api.mainSiteState.marketItemValues = { '/items/a': { 1: 999 } };

    const original = api.mainSiteState.marketItemValues;
    expect(api.mergeStoredMarketItemValues()).toBe(true);
    expect(api.mainSiteState.marketItemValues).not.toBe(original);
    expect(api.mainSiteState.marketItemValues['/items/a']['0']).toBe(100);
    expect(api.mainSiteState.marketItemValues['/items/a']['1']).toBe(999);
    expect(api.mainSiteState.marketItemValues['/items/b']['0']).toBe(50);

    // 幂等：再次合并不改变引用
    const before = api.mainSiteState.marketItemValues;
    expect(api.mergeStoredMarketItemValues()).toBe(false);
    expect(api.mainSiteState.marketItemValues).toBe(before);
  });

  it('getMergedMarketItemValues 记忆化：状态不变返回同一引用，任一状态引用替换后重建', () => {
    const { api } = loadScriptTestApi();

    api.mainSiteState.syntheticMarketItemValues = {
      '/items/a': { 0: 100, 1: 110 },
      '/items/b': { 0: 50 },
    };
    // WS 真实估算只覆盖 /items/a 的 1 级（如全量快照/LS 合并后仅覆盖该物品的该等级）
    api.mainSiteState.marketItemValues = { '/items/a': { 1: 999 } };

    const first = api.getMergedMarketItemValues();
    expect(first).toEqual({ '/items/a': { 0: 100, 1: 999 }, '/items/b': { 0: 50 } });

    // 两个状态引用均未变：命中缓存，返回同一对象（读放大消除的收益面）
    expect(api.getMergedMarketItemValues()).toBe(first);

    // 失效源 1：WS 捕获/订单簿合并（captureMarketItemValues 均整体替换 official 引用）
    api.mainSiteState.marketItemValues = { '/items/a': { 0: 100, 1: 120 } };
    const second = api.getMergedMarketItemValues();
    expect(second).not.toBe(first);
    expect(second['/items/a']['1']).toBe(120);

    // 失效源 2：合成 fetch 整体赋值 synthetic 引用
    api.mainSiteState.syntheticMarketItemValues = { '/items/syn': { 0: 11 } };
    const third = api.getMergedMarketItemValues();
    expect(third).not.toBe(second);
    expect(third['/items/syn']['0']).toBe(11);
  });

  it('mergeStoredMarketItemValues：跳过 __proto__ 键，不改写缓存对象原型（【一般-1】复核）', () => {
    const consoleStub = { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { api, pageWindow } = loadScriptTestApi({ console: consoleStub });

    // 顶层写入由计算键（CreateDataProperty）改为普通赋值后，"__proto__" 键会命中
    // 访问器改写对象原型而非创建自有键。LS 数据经 JSON.parse 可携带 "__proto__"
    // 自有键（用原始 JSON 串构造，避免对象字面量把该键变成原型设置），须显式跳过。
    pageWindow.localStorage = {
      getItem: (key) =>
        key === 'marketItemValues'
          ? '{"marketValuesVersion":42,"marketItemValues":{"__proto__":{"0":1},"/items/a":{"0":100}}}'
          : null,
    };
    api.mainSiteState.marketItemValues = {};
    const before = api.mainSiteState.marketItemValues;

    expect(api.mergeStoredMarketItemValues()).toBe(true);
    const cache = api.mainSiteState.marketItemValues;
    expect(cache).not.toBe(before);
    // '__proto__' 既不成为缓存自有键，也不改写缓存对象原型（与脚本沙箱同 realm
    // 的普通对象原型比较，跨 realm 不能用本文件 Object.prototype 恒等断言）。
    expect(Object.hasOwn(cache, '__proto__')).toBe(false);
    const plainProto = Object.getPrototypeOf(api.mainSiteState);
    expect(Object.getPrototypeOf(cache)).toBe(plainProto);
    // 正常物品合并不受影响
    expect(cache['/items/a']['0']).toBe(100);
  });

  it('缓存条目剥离 marketItemValues/marketEstimateSource，响应侧默认仍携带', () => {
    const { api, gmStore } = loadScriptTestApi();

    // 官方估算先到位（WS 全量快照）
    api.mainSiteState.marketItemValues = { '/items/a': { 0: 100 } };

    const entry = api.persistProfileCacheEntry({ sharableCharacter: { name: 'Cached' }, characterSkills: [] });
    expect(entry).toBeTruthy();

    // N3：GM 存储的缓存条目不再挂全量市场快照（50 条 ×50 冗余序列化的消除点），
    // 来源标记同属市场挂载块、一并剥离（缓存条目无消费方）。
    const stored = gmStore.get('mwi.tm.import.profileCache.v1');
    expect(stored?.entries?.length).toBe(1);
    const cachedPayload = stored.entries[0].payload;
    expect(Object.prototype.hasOwnProperty.call(cachedPayload, 'marketItemValues')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(cachedPayload, 'marketEstimateSource')).toBe(false);
    expect(cachedPayload.profile.sharableCharacter).toEqual({ name: 'Cached' });

    // 响应侧（默认 includeMarket=true）重建载荷仍携带市场数据与来源标记
    const responsePayload = api.buildCachedProfilePayload({ sharableCharacter: { name: 'Cached' } });
    expect(responsePayload.marketItemValues).toEqual({ '/items/a': { 0: 100 } });
    expect(responsePayload.marketEstimateSource).toBe('official');
  });

  it('按实际估值标注来源，仅为混合载荷列出合成物品和等级', () => {
    const { api } = loadScriptTestApi();

    // 冷启动：LS 无键 + WS 未推 + 合成 fetch 未完成 → merged 为空
    api.captureCurrentCharacterState({
      type: 'init_character_data',
      character: { id: 101, name: 'Current Player' },
      characterSkills: [{ skillHrid: '/skills/melee', level: 42 }],
      characterItems: [{ itemHrid: '/items/basic_sword', count: 1 }],
      combatUnit: {},
      actionTypeFoodSlotsMap: { food: {} },
      actionTypeDrinkSlotsMap: { drink: {} },
    });

    const snapshotPayload = api.buildCurrentCharacterPayload();
    expect(snapshotPayload).toBeTruthy();
    expect(Object.prototype.hasOwnProperty.call(snapshotPayload, 'marketItemValues')).toBe(false);
    // 空载荷冗余标记：来源标记描述「本载荷所携数值」的来源，0 个值无来源
    // 可言——无条件挂 'synthetic' 会让 app 侧 main-site-current-character 格式（计数行
    // 恒显示）渲染「合成中价估值：0 个物品」的自相矛盾反馈。
    expect(Object.prototype.hasOwnProperty.call(snapshotPayload, 'marketEstimateSource')).toBe(false);

    const cachedPayload = api.buildCachedProfilePayload({ sharableCharacter: { name: 'Cached' } });
    expect(Object.prototype.hasOwnProperty.call(cachedPayload, 'marketItemValues')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(cachedPayload, 'marketEstimateSource')).toBe(false);

    // 对照：合成行情到位后（官方估算仍空）两字段同时挂载、来源如实标 synthetic
    api.mainSiteState.syntheticMarketItemValues = { '/items/syn': { 0: 10 } };
    const syntheticSnapshot = api.buildCurrentCharacterPayload();
    expect(syntheticSnapshot.marketItemValues).toEqual({ '/items/syn': { 0: 10 } });
    expect(syntheticSnapshot.marketEstimateSource).toBe('synthetic');
    const syntheticCached = api.buildCachedProfilePayload({ sharableCharacter: { name: 'Cached' } });
    expect(syntheticCached.marketItemValues).toEqual({ '/items/syn': { 0: 10 } });
    expect(syntheticCached.marketEstimateSource).toBe('synthetic');
    expect(syntheticSnapshot).not.toHaveProperty('syntheticItemHrids');
    expect(syntheticSnapshot).not.toHaveProperty('syntheticLevelKeys');

    // 混合：官方 1 件（/items/official）+ 合成独有 2 件（/items/syn_a、/items/syn_b）；
    // /items/official 的等级 1 为官方缓存未覆盖、由合成行情补齐的等级（【一般-5】）。
    api.mainSiteState.marketItemValues = { '/items/official': { 0: 100 } };
    api.mainSiteState.syntheticMarketItemValues = {
      '/items/official': { 0: 50, 1: 55 },
      '/items/syn_a': { 0: 10 },
      '/items/syn_b': { 1: 20 },
    };

    const mixedSnapshot = api.buildCurrentCharacterPayload();
    expect(mixedSnapshot.marketEstimateSource).toBe('official');
    // merged 官方优先：/items/official 取官方值 100（合成 50 被覆盖）
    expect(mixedSnapshot.marketItemValues['/items/official']['0']).toBe(100);
    expect(mixedSnapshot.syntheticItemHrids).toEqual(['/items/syn_a', '/items/syn_b']);
    // 【一般-5】等级级来源真值：官方未覆盖的等级 1 进 syntheticLevelKeys；
    // 官方覆盖的等级 0（合成 50 被覆盖）不进清单。
    expect(mixedSnapshot.marketItemValues['/items/official']['1']).toBe(55);
    expect(mixedSnapshot.syntheticLevelKeys).toEqual({ '/items/official': ['1'] });

    const mixedCached = api.buildCachedProfilePayload({ sharableCharacter: { name: 'Cached' } });
    expect(mixedCached.marketEstimateSource).toBe('official');
    expect(mixedCached.syntheticItemHrids).toEqual(['/items/syn_a', '/items/syn_b']);
    expect(mixedCached.syntheticLevelKeys).toEqual({ '/items/official': ['1'] });

    // 纯官方：合成缓存清空后清单为空不挂（零体积增量）
    api.mainSiteState.syntheticMarketItemValues = {};
    const pureOfficialSnapshot = api.buildCurrentCharacterPayload();
    expect(pureOfficialSnapshot.marketEstimateSource).toBe('official');
    expect(Object.prototype.hasOwnProperty.call(pureOfficialSnapshot, 'syntheticItemHrids')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(pureOfficialSnapshot, 'syntheticLevelKeys')).toBe(false);
  });

  it('#18：导入状态文案混合载荷分列官方/合成计数（逐件真值不丢失）', () => {
    const { api } = loadScriptTestApi();

    const mixedPayload = {
      marketItemValues: { '/items/a': { 0: 100 }, '/items/b': { 1: 200 }, '/items/c': { 0: 300 } },
      marketEstimateSource: 'official',
      syntheticItemHrids: ['/items/b', '/items/c'],
    };
    const mixedText = api.describeMarketItemValuesStatus(mixedPayload);
    // 计数绑定所属分列段（整句断言，对齐 app 侧「Official estimates: N items」绑定式）：
    // 分列文案两个数字槽位若对调（officialCount/syntheticCount 互换），两数字只是换段、
    // 均仍在句中——裸数字 toContain('1')/toContain('2') 对互换不敏感，绑定句段即双双失败。
    expect(mixedText).toContain('官方估值已透传：1 个物品'); // 官方段 = 清单外 1 件
    expect(mixedText).toContain('合成中价估值：2 个物品'); // 合成段 = 清单 2 件（「合成」入句由本断言覆盖）

    // 清单为空/缺失：维持官方文案（旧载荷向后兼容）
    const officialText = api.describeMarketItemValuesStatus({
      marketItemValues: { '/items/a': { 0: 100 } },
      marketEstimateSource: 'official',
    });
    expect(officialText).toContain('官方估值已透传：1 个物品'); // 计数同样绑定官方句段
    expect(officialText).not.toContain('合成');
  });

  it('导入状态文案区分官方估算与合成中价来源（旧载荷无标记兼容）', () => {
    const { api } = loadScriptTestApi();

    const payloadWith = (source) => ({
      marketItemValues: { '/items/a': { 0: 100 }, '/items/b': { 1: 200 }, '/items/c': { 0: 300 } },
      ...(source ? { marketEstimateSource: source } : {}),
    });

    // official：现文案（zh 沙箱）
    expect(api.describeMarketItemValuesStatus(payloadWith('official'))).toContain('3');
    // synthetic：如实标注合成中价兜底（N5 用户面失真的修复点）
    const syntheticText = api.describeMarketItemValuesStatus(payloadWith('synthetic'));
    expect(syntheticText).toContain('3');
    expect(syntheticText).toContain('合成');
    expect(syntheticText).not.toContain('官方估值已透传');
    // 旧载荷/复制粘贴载荷无标记字段：维持现文案（向后兼容，不劣化）
    expect(api.describeMarketItemValuesStatus(payloadWith())).toContain('3');
    expect(api.describeMarketItemValuesStatus(payloadWith())).not.toContain('合成');
    // 空载荷：0 个物品（该分支文案本就诚实，不按来源分叉）
    expect(api.describeMarketItemValuesStatus({})).toContain('0');
  });

  it('团队导入成功反馈附带官方估值计数（与单人路径口径一致）', () => {
    const { api } = loadScriptTestApi();

    // 团队响应顶层不带 marketItemValues，快照挂各 member 载荷（同一份 merged 共享
    // 快照）。文案拼接逻辑自 #22 起提取到顶层可注入纯函数 buildTeamImportFeedbackText，
    // 此处以行为断言覆盖「成功反馈必须附带估值计数」——团队导入（auto 主链路）缺失
    // 该计数时，「透传为 0」故障只能等 tooltip 全是挂单价才被排查（第 20 轮修复目标
    // 的补齐）；本块行为断言不锁实现细节（变量名/模板字符串），重构即不碎；接线
    // 护栏有意更严（锁定关键参数形态），取舍说明见下方 #22 P1/P2 注释。
    const payload = {
      marketItemValues: { '/items/a': { 0: 100 }, '/items/b': { 1: 200 }, '/items/c': { 0: 300 } },
      marketEstimateSource: 'official',
    };

    // 全部成功分支：与单人路径同为「importSuccess + 估值文案」拼接
    const allSuccessZh = api.buildTeamImportFeedbackText({
      uiLanguage: 'zh',
      summary: '',
      firstSuccessPayload: payload,
    });
    expect(allSuccessZh).toContain('导入成功');
    // 估值计数绑定整句（对齐 app 侧绑定式断言）：计数脱离「官方估值已透传」句段即失败
    expect(allSuccessZh).toContain('官方估值已透传：3 个物品');

    const allSuccessEn = api.buildTeamImportFeedbackText({
      uiLanguage: 'en',
      summary: '',
      firstSuccessPayload: payload,
    });
    expect(allSuccessEn).toContain('Import successful');
    // 估值句恒为 zh：describeMarketItemValuesStatus 的 UI_TEXT 不随 uiLanguage 分叉
    expect(allSuccessEn).toContain('官方估值已透传：3 个物品');

    // 部分成功分支：summary 之后同样附带估值文案（summary 由真实拼接器生成，不手写）
    const partialSummaryZh = api.formatTeamImportSummary(1, [{ name: 'A', message: 'x' }], 'zh');
    const partialZh = api.buildTeamImportFeedbackText({
      uiLanguage: 'zh',
      summary: partialSummaryZh,
      firstSuccessPayload: payload,
    });
    expect(partialZh).toContain('导入完成');
    expect(partialZh).toContain('成功 1 人');
    expect(partialZh).toContain('官方估值已透传：3 个物品');

    const partialSummaryEn = api.formatTeamImportSummary(1, [{ name: 'A', message: 'x' }], 'en');
    const partialEn = api.buildTeamImportFeedbackText({
      uiLanguage: 'en',
      summary: partialSummaryEn,
      firstSuccessPayload: payload,
    });
    expect(partialEn).toContain('Import finished');
    expect(partialEn).toContain('官方估值已透传：3 个物品'); // 同上：估值句恒 zh（含 issue 未点名的同型处）

    // 空估值载荷：如实显示 0 个物品（透传故障在导入瞬间可见）
    const emptyZh = api.buildTeamImportFeedbackText({ uiLanguage: 'zh', summary: '', firstSuccessPayload: {} });
    expect(emptyZh).toContain('0');

    // 接线护栏（#22 P1/P2）：锁定 importTeamMainSiteResponse 体内对
    // buildTeamImportFeedbackText 的调用必须传 successfulMembers[0]?.payload——
    // 这是「取首个成功 member 载荷」的关键接线（团队响应顶层无 marketItemValues，
    // 未过滤的 members[0] 可能是失败 member，误传两者都会让计数恒 0 静默回归）。
    // [^}]* 限定参数在同一对象字面量内：即使纯函数定义挪到 importTeamMainSiteResponse
    // 之后（定义签名含 buildTeamImportFeedbackText({ 但无该参数形态），或文件后部
    // 再出现同名引用，体内调用被删时护栏仍会报警（P2 收紧点）。
    expect(scriptSource).toMatch(
      /function importTeamMainSiteResponse[\s\S]*?buildTeamImportFeedbackText\(\s*\{[^}]*firstSuccessPayload:\s*successfulMembers\[0\]\?\.payload/,
    );
  });

  // 迷宫商店升级等级（2026-09-16）：主站角色未购买升级（characterInfo 全 0）时导入会把
  // 用户手填等级整包清零，而状态栏此前只报格式与官方估值计数 ⇒ 配置无声消失。
  // 摘要由 app 侧 mapper 单点判定并随桥接响应回传，脚本只做措辞。
  it('迷宫商店升级等级覆盖提示：清零/改写/等值/未携带四态（中英文）', () => {
    const { api } = loadScriptTestApi();

    // 清零：明示覆盖来源 + 被清除的项数（用户最需要当场知道的一类覆盖）
    const clearedZh = api.describeLabyrinthUpgradesStatus(
      { levelCount: 0, previousLevelCount: 5, changed: true, cleared: true },
      'zh',
    );
    expect(clearedZh).toContain('原有 5 项');
    expect(clearedZh).toContain('已被清除');
    expect(
      api.describeLabyrinthUpgradesStatus({ levelCount: 0, previousLevelCount: 5, changed: true, cleared: true }, 'en'),
    ).toContain('5 manual level(s) cleared');

    // 改写为非零等级：给出覆盖后项数与原项数
    expect(
      api.describeLabyrinthUpgradesStatus(
        { levelCount: 2, previousLevelCount: 1, changed: true, cleared: false },
        'zh',
      ),
    ).toContain('已按主站数据覆盖：2 项（原 1 项）');

    // 等值（changed=false）/未携带（null）/畸形摘要：空串——调用方过滤空段 ⇒ 不刷噪音
    expect(
      api.describeLabyrinthUpgradesStatus(
        { levelCount: 3, previousLevelCount: 3, changed: false, cleared: false },
        'zh',
      ),
    ).toBe('');
    expect(api.describeLabyrinthUpgradesStatus(null, 'zh')).toBe('');
    expect(api.describeLabyrinthUpgradesStatus('no-data', 'zh')).toBe('');
    expect(api.describeLabyrinthUpgradesStatus({}, 'zh')).toBe('');

    // 计数字段缺失/非数字：回落 0，不得把 undefined/NaN 塞进用户面文案
    const fallback = api.describeLabyrinthUpgradesStatus({ changed: true, cleared: true }, 'zh');
    expect(fallback).toContain('原有 0 项');
    expect(fallback).not.toContain('undefined');
    expect(fallback).not.toContain('NaN');
  });

  it('单人导入成功反馈：覆盖提示拼接在估值文案之后，无提示时与旧文案逐字节一致', () => {
    const { api } = loadScriptTestApi();
    const payload = { marketItemValues: { '/items/a': { 0: 100 } }, marketEstimateSource: 'official' };

    // 无覆盖提示：输出必须与旧实现 `${importSuccess} ${marketValuesStatus}` 逐字节一致
    //（老载荷/等值覆盖不应因本次改动多出空格或空段）。
    expect(api.buildSingleImportFeedbackText({ uiLanguage: 'zh', payload, labyrinthUpgradesImport: null })).toBe(
      `导入成功。 ${api.describeMarketItemValuesStatus(payload)}`,
    );

    const cleared = api.buildSingleImportFeedbackText({
      uiLanguage: 'zh',
      payload,
      labyrinthUpgradesImport: { levelCount: 0, previousLevelCount: 5, changed: true, cleared: true },
    });
    expect(cleared).toContain('导入成功。');
    expect(cleared).toContain('官方估值已透传：1 个物品');
    expect(cleared).toContain('原有 5 项');
  });

  it('团队导入反馈同样携带覆盖提示（摘要由 mergeLabyrinthUpgradesImportSummary 累积）', () => {
    const { api } = loadScriptTestApi();
    const payload = { marketItemValues: { '/items/a': { 0: 100 } } };

    const text = api.buildTeamImportFeedbackText({
      uiLanguage: 'zh',
      summary: '',
      firstSuccessPayload: payload,
      labyrinthUpgradesImport: { levelCount: 0, previousLevelCount: 2, changed: true, cleared: true },
    });

    expect(text).toContain('导入成功');
    expect(text).toContain('官方估值已透传：1 个物品');
    expect(text).toContain('原有 2 项');
    // 无覆盖提示时不得多出空段（老脚本载荷 / 等值覆盖）：段间恒为单个空格
    expect(api.buildTeamImportFeedbackText({ uiLanguage: 'zh', summary: '', firstSuccessPayload: payload })).toBe(
      `导入成功。 ${api.describeMarketItemValuesStatus(payload)}`,
    );

    // 接线护栏：① 团队路径必须传累积后的覆盖摘要（见下一用例的聚合规则），
    // ② 单人路径摘要必须取自 appResponse（app 侧 mapper 单点判定）；
    // ③ 脚本自身不得出现 characterInfo 等级字段名（禁止就地重算等级口径，
    //    与「目录 key / 取值口径单点」同一教训）。
    expect(scriptSource).toMatch(
      /buildTeamImportFeedbackText\(\s*\{[^}]*labyrinthUpgradesImport:\s*lastLabyrinthUpgradesImport/,
    );
    expect(scriptSource).toMatch(
      /lastLabyrinthUpgradesImport = mergeLabyrinthUpgradesImportSummary\(\s*lastLabyrinthUpgradesImport,\s*appResponse\.labyrinthUpgradesImport,?\s*\)/,
    );
    expect(scriptSource).toMatch(
      /buildSingleImportFeedbackText\(\s*\{[^}]*labyrinthUpgradesImport:\s*appResponse\.labyrinthUpgradesImport/,
    );
    expect(scriptSource).not.toContain('labyrinthCombatDamageLevel');
    expect(scriptSource).not.toContain('labyrinthAttackSpeedLevel');
  });

  // 回归护栏（本次自审发现）：团队成员的载荷只有「当前角色」那个 carry characterInfo
  //（buildTeamMemberResponse 的 isCurrent 分支 → 当前角色载荷；其余 member 是缓存分享档，
  // 模拟器侧保留等级 ⇒ 摘要 null）。当前角色通常不是最后一个成功导入的 member，
  // 若用「最后一个 member 的结果」直接覆盖，覆盖提示会被 null 冲掉 ⇒ 团队导入重新变成
  // 「配置无声消失」。三态断言：null 不冲掉已有摘要 / 新摘要胜出（最后写入者生效）/ 全 null 得 null。
  it('团队覆盖摘要聚合：后续 member 的 null 不得冲掉已有摘要', () => {
    const { api } = loadScriptTestApi();
    const cleared = { levelCount: 0, previousLevelCount: 2, changed: true, cleared: true };
    const applied = { levelCount: 3, previousLevelCount: 0, changed: true, cleared: false };

    let summary = null;
    // member1：当前角色（含 characterInfo）→ 有效覆盖摘要
    summary = api.mergeLabyrinthUpgradesImportSummary(summary, cleared);
    expect(summary).toBe(cleared);
    // member2..4：缓存分享档 → null，必须保留 member1 的摘要
    summary = api.mergeLabyrinthUpgradesImportSummary(summary, null);
    summary = api.mergeLabyrinthUpgradesImportSummary(summary, undefined);
    expect(summary).toBe(cleared);
    // member5：若真出现第二个携带等级的载荷，最后写入者胜出
    summary = api.mergeLabyrinthUpgradesImportSummary(summary, applied);
    expect(summary).toBe(applied);
    // 全 null：保持 null（反馈面据此沉默）
    expect(api.mergeLabyrinthUpgradesImportSummary(null, null)).toBeNull();
    expect(api.mergeLabyrinthUpgradesImportSummary(null, undefined)).toBeNull();
  });

  it('合并装配缺失提示并完整列出四名队友，保留其他导入结果', () => {
    const { api } = loadScriptTestApi();
    const failures = ['aaaa', 'bbb', 'ccc', 'ddd'].map((name) => ({
      name,
      reason: 'view-loadout-required',
      message: '尚未捕获该队友的组队装配，或装配缓存已过期。请打开该队友的查看装配后重试；本次未使用个人装备替代。',
    }));
    const summary = api.formatTeamImportSummary(1, failures, 'zh');
    expect(summary).toBe('成功 1 人，失败 4 人（请打开以下队友的查看装配后重试：[aaaa]、[bbb]、[ccc]、[ddd]）。');
    expect(api.formatTeamImportSummary(1, failures, 'en')).toBe(
      '1 succeeded, 4 failed (Open View Loadout for these teammates and retry: [aaaa], [bbb], [ccc], [ddd]).',
    );
    const feedback = api.buildTeamImportFeedbackText({
      uiLanguage: 'zh',
      summary,
      firstSuccessPayload: { marketItemValues: { a: 1 } },
    });
    expect(feedback).toContain(summary);
    expect(feedback).toContain('官方估值已透传');
    const mixed = api.formatTeamImportSummary(1, [...failures, { name: 'Other', message: '连接超时' }], 'zh');
    expect(mixed).toContain('[ddd]');
    expect(mixed).toContain('Other: 连接超时');
    expect(mixed).toContain('失败 5 人');
    // 兼容还未刷新的旧版主站页面（没有 reason 字段）。
    expect(api.formatTeamImportSummary(1, [{ name: 'Old', message: failures[0].message }], 'zh')).toContain(
      '请打开以下队友的查看装配后重试：[Old]',
    );
  });

  it('队友名字以黄色粗体文本呈现，重绘清除高亮且不解析名字中的 HTML', () => {
    const { api } = loadScriptTestApi();
    const dom = new JSDOM('<span id="status"></span>');
    const status = dom.window.document.getElementById('status');
    const names = ['aaaa', 'bbb', 'ccc', '<img src=x onerror=alert(1)>'];
    const summary = api.formatTeamImportSummary(
      1,
      names.map((name) => ({ name, reason: 'view-loadout-required' })),
      'zh',
    );
    api.renderImportStatusText(status, summary, names);
    expect(status.textContent).toBe(summary);
    const highlighted = [...status.querySelectorAll('strong')];
    expect(highlighted.map((node) => node.textContent)).toEqual(names.map((name) => `[${name}]`));
    expect(highlighted.every((node) => node.style.color.includes('--warning') && node.style.fontWeight === '700')).toBe(
      true,
    );
    expect(status.querySelector('img')).toBeNull();
    api.renderImportStatusText(status, '等待主站响应');
    expect(status.textContent).toBe('等待主站响应');
    expect(status.querySelector('strong')).toBeNull();
    dom.window.close();
  });

  it('formatTeamImportSummary：部分成功摘要拼装（0/1/2/3+ 失败、中英文、空名回落）', () => {
    const { api } = loadScriptTestApi();

    // 无失败：空串（全部成功分支不拼 summary）
    expect(api.formatTeamImportSummary(2, [], 'zh')).toBe('');
    expect(api.formatTeamImportSummary(2, [], 'en')).toBe('');

    // 1 个失败
    expect(api.formatTeamImportSummary(1, [{ name: 'A', message: 'x' }], 'zh')).toBe('成功 1 人，失败 1 人（A: x）。');
    expect(api.formatTeamImportSummary(1, [{ name: 'A', message: 'x' }], 'en')).toBe('1 succeeded, 1 failed (A: x).');

    // 2 个失败：分隔符按语言分叉（zh 全角分号 / en 分号+空格）
    expect(
      api.formatTeamImportSummary(
        2,
        [
          { name: 'A', message: 'x' },
          { name: 'B', message: 'y' },
        ],
        'zh',
      ),
    ).toBe('成功 2 人，失败 2 人（A: x；B: y）。');
    expect(
      api.formatTeamImportSummary(
        2,
        [
          { name: 'A', message: 'x' },
          { name: 'B', message: 'y' },
        ],
        'en',
      ),
    ).toBe('2 succeeded, 2 failed (A: x; B: y).');

    // 3+ 失败：只预览前 2 个 + 超限后缀
    expect(
      api.formatTeamImportSummary(
        2,
        [
          { name: 'A', message: 'x' },
          { name: 'B', message: 'y' },
          { name: 'C', message: 'z' },
        ],
        'zh',
      ),
    ).toBe('成功 2 人，失败 3 人（A: x；B: y……另有 1 个失败）。');
    expect(
      api.formatTeamImportSummary(
        2,
        [
          { name: 'A', message: 'x' },
          { name: 'B', message: 'y' },
          { name: 'C', message: 'z' },
        ],
        'en',
      ),
    ).toBe('2 succeeded, 3 failed (A: x; B: y… +1 more).');

    // 空名/空消息回落：name → '-', message → importFailed 文案
    const fallbackZh = api.formatTeamImportSummary(1, [{}], 'zh');
    expect(fallbackZh).toContain('-: ');
    expect(fallbackZh).toContain('导入失败');
    const fallbackEn = api.formatTeamImportSummary(1, [{}], 'en');
    expect(fallbackEn).toContain('-: ');
    expect(fallbackEn).toContain('Import failed');
  });

  it('fetchSyntheticMarketItemValues：挂起中返回 false（不再谎报成功），完成后返回 true', async () => {
    const consoleStub = { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { api, pageWindow } = loadScriptTestApi({ console: consoleStub });

    pageWindow.location = { hostname: 'www.milkywayidle.com' };
    let resolveFetch;
    pageWindow.fetch = () =>
      new Promise((resolve) => {
        resolveFetch = resolve;
      });

    const first = api.fetchSyntheticMarketItemValues();
    // 挂起窗口内的第二次调用返回 false（旧实现返回 true 会误导基于返回值的重试判定），
    // 且由 inFlight 守卫挡下、不会双发（fetch mock 仅被赋值一次）。
    await expect(api.fetchSyntheticMarketItemValues()).resolves.toBe(false);
    expect(resolveFetch).toBeDefined();

    resolveFetch({
      ok: true,
      text: () => Promise.resolve(JSON.stringify({ marketData: { '/items/x': { 0: { a: 10, b: 6 } } } })),
    });
    await expect(first).resolves.toBe(true);
    expect(api.mainSiteState.syntheticMarketItemValues['/items/x']['0']).toBe(8);
  });

  it('fetchSyntheticMarketItemValues：超时中止后复位 inFlight 并返回 false（可重新发起）', async () => {
    vi.useFakeTimers();
    try {
      const consoleStub = { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
      const { api, pageWindow } = loadScriptTestApi({ console: consoleStub });

      pageWindow.location = { hostname: 'www.milkywayidle.com' };
      let fetchCount = 0;
      pageWindow.fetch = (_url, options) => {
        fetchCount += 1;
        if (fetchCount === 1) {
          // 永不 resolve 的挂起 fetch，仅响应 abort 信号（模拟网络停滞）
          return new Promise((_resolve, reject) => {
            options?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          });
        }
        return Promise.resolve({
          ok: true,
          text: () => Promise.resolve(JSON.stringify({ marketData: { '/items/y': { 0: { a: 4, b: 2 } } } })),
        });
      };

      const first = api.fetchSyntheticMarketItemValues();
      // 推进假计时器触发 15s 超时中止（AbortController signal reject → catch → false）
      await vi.advanceTimersByTimeAsync(15000);
      await expect(first).resolves.toBe(false);
      expect(api.mainSiteState.syntheticMarketFetchInFlight).toBe(false);

      // inFlight 已复位：第二次调用可重新发起请求（N2「下次导入退避重试」入口的前提）
      await expect(api.fetchSyntheticMarketItemValues()).resolves.toBe(true);
      expect(fetchCount).toBe(2);
      expect(api.mainSiteState.syntheticMarketItemValues['/items/y']['0']).toBe(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('fetchSyntheticMarketItemValues：页面无 AbortController 时降级为无 signal 请求，流程照常完成', async () => {
    const consoleStub = { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { api, pageWindow } = loadScriptTestApi({ console: consoleStub });

    pageWindow.location = { hostname: 'www.milkywayidle.com' };
    // 模拟页面 realm 无 AbortController（#16 门控的降级形态）：typeof 门控 → controller=null
    delete pageWindow.AbortController;
    const fetchMock = vi.fn(() =>
      Promise.resolve({
        ok: true,
        text: () => Promise.resolve(JSON.stringify({ marketData: { '/items/z': { 0: { a: 8, b: 4 } } } })),
      }),
    );
    pageWindow.fetch = fetchMock;

    await expect(api.fetchSyntheticMarketItemValues()).resolves.toBe(true);
    // 降级契约：不传 signal（第二参数为 undefined），请求照常发出，finally 复位 inFlight
    expect(fetchMock).toHaveBeenCalledWith(expect.any(String), undefined);
    expect(api.mainSiteState.syntheticMarketItemValues['/items/z']['0']).toBe(6);
    expect(api.mainSiteState.syntheticMarketFetchInFlight).toBe(false);
  });

  it('fetchSyntheticMarketItemValues：页面 AbortController 构造抛错时返回 false 且复位 inFlight（守卫不锁死）', async () => {
    const consoleStub = { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { api, pageWindow } = loadScriptTestApi({ console: consoleStub });

    pageWindow.location = { hostname: 'www.milkywayidle.com' };
    // 模拟页面把 AbortController 覆盖成不可构造的实现（typeof 门控可通过，但 new 抛错）
    pageWindow.AbortController = function BrokenAbortController() {
      throw new Error('broken');
    };
    const fetchMock = vi.fn(() => Promise.resolve({ ok: true, text: () => Promise.resolve('{}') }));
    pageWindow.fetch = fetchMock;

    await expect(api.fetchSyntheticMarketItemValues()).resolves.toBe(false);
    // 构造抛错发生在 fetch 之前：请求未发出；catch 返 false + finally 复位 inFlight
    expect(fetchMock).not.toHaveBeenCalled();
    expect(api.mainSiteState.syntheticMarketFetchInFlight).toBe(false);
  });

  it('N2：导入请求惰性补 LS merge，单人载荷同步携带；缓存为空时才触发合成兜底 fetch', async () => {
    const consoleStub = { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { api, gmStore, pageWindow, sandboxWindow } = loadScriptTestApi({
      console: consoleStub,
      mainSiteMode: true,
    });

    // init（启动链：LS 为空 → merge false → fetch fire-and-forget；此时 fetch 未 mock，静默返回 false）
    api.initMainSiteBridge();
    const poll = sandboxWindow.__pollCallbacks.at(-1);
    expect(typeof poll).toBe('function');

    // 喂当前角色快照：单人分支 buildCurrentMainSiteResponse 需要 init_character_data
    // 快照才会构建有效载荷（对齐既有「pure-number character name」用例的前置）。
    api.captureCurrentCharacterState({
      type: 'init_character_data',
      character: { id: 101, name: 'Current Player' },
      characterSkills: [{ skillHrid: '/skills/melee', level: 42 }],
      characterItems: [{ itemHrid: '/items/basic_sword', count: 1 }],
      combatUnit: {},
      actionTypeFoodSlotsMap: { food: {} },
      actionTypeDrinkSlotsMap: { drink: {} },
    });

    let fetchCount = 0;
    pageWindow.location = { hostname: 'www.milkywayidle.com' };
    pageWindow.fetch = () => {
      fetchCount += 1;
      return Promise.resolve({ ok: false, status: 503, text: () => Promise.resolve('') });
    };

    // 第一次导入请求（LS 仍为空、官方估算缓存为空）：ensure 触发合成兜底 fetch（退避重试入口）
    gmStore.set('mwi.tm.import.request.v1', { requestId: 'req-empty', target: 'active-player' });
    poll();
    await vi.waitFor(() => {
      expect(fetchCount).toBe(1);
    });
    expect(api.mainSiteState.marketItemValues).toEqual({});

    // 主站登录后写入 LS 键（晚于 document-start 的「后写」场景）+ 新导入请求到达
    pageWindow.localStorage = {
      getItem: (key) =>
        key === 'marketItemValues'
          ? JSON.stringify({ marketValuesVersion: 42, marketItemValues: { '/items/late': { 0: 700 } } })
          : null,
    };
    gmStore.set('mwi.tm.import.request.v1', { requestId: 'req-ls-late', target: 'active-player' });
    poll();

    // 惰性补 merge 生效：官方估算缓存获得 LS 数据；merge 成功 → 不再触发合成兜底 fetch
    expect(api.mainSiteState.marketItemValues['/items/late']['0']).toBe(700);
    expect(fetchCount).toBe(1);

    // 单人分支在响应构建前完成 merge：响应载荷同步携带市场数据与 official 来源标记
    const response = gmStore.get('mwi.tm.import.response.v1');
    expect(response?.requestId).toBe('req-ls-late');
    expect(response?.payload?.marketItemValues?.['/items/late']?.['0']).toBe(700);
    expect(response?.payload?.marketEstimateSource).toBe('official');
  });

  it('N2：changed 双义性——官方估算缓存非空时不触发合成兜底 fetch', async () => {
    const consoleStub = { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { api, gmStore, pageWindow, sandboxWindow } = loadScriptTestApi({
      console: consoleStub,
      mainSiteMode: true,
    });

    // init（LS 空 → 启动链 fetch，此时未 mock、无操作）
    api.initMainSiteBridge();
    const poll = sandboxWindow.__pollCallbacks.at(-1);
    expect(typeof poll).toBe('function');

    let fetchCount = 0;
    pageWindow.location = { hostname: 'www.milkywayidle.com' };
    pageWindow.fetch = () => {
      fetchCount += 1;
      return Promise.resolve({ ok: true, text: () => Promise.resolve('{}') });
    };

    // 变体 A：WS 已捕获数据、LS 无键（merge 返回 false 的含义是「LS 无键」而非「无数据」）
    api.mainSiteState.marketItemValues = { '/items/ws': { 0: 1 } };
    gmStore.set('mwi.tm.import.request.v1', { requestId: 'req-ws-only', target: 'active-player' });
    poll();
    await vi.waitFor(() => {
      expect(fetchCount).toBe(0);
    });
    expect(api.mainSiteState.marketItemValues['/items/ws']['0']).toBe(1);

    // 变体 B：LS 有键但与缓存全重叠（merge 返回 false 的含义是「无新增」）——同样不 fetch
    pageWindow.localStorage = {
      getItem: (key) =>
        key === 'marketItemValues'
          ? JSON.stringify({ marketValuesVersion: 1, marketItemValues: { '/items/ws': { 0: 1 } } })
          : null,
    };
    gmStore.set('mwi.tm.import.request.v1', { requestId: 'req-fully-covered', target: 'active-player' });
    poll();
    await vi.waitFor(() => {
      expect(fetchCount).toBe(0);
    });
    expect(api.mainSiteState.marketItemValues['/items/ws']['0']).toBe(1);
  });

  it('启动链（#19）：官方估算缓存非空且 LS 全覆盖（merge 幂等返 false）时不触发合成兜底 fetch', async () => {
    const consoleStub = { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { api, pageWindow } = loadScriptTestApi({
      console: consoleStub,
      mainSiteMode: true,
    });

    let fetchCount = 0;
    pageWindow.location = { hostname: 'www.milkywayidle.com' };
    pageWindow.fetch = () => {
      fetchCount += 1;
      return Promise.resolve({ ok: true, text: () => Promise.resolve('{}') });
    };

    // WS 已捕获官方估算 + LS 数据与缓存全重叠（merge 幂等返 false）——
    // 启动链的双守卫（merge 返 false 且缓存整体为空）应拦下多余的合成行情拉取。
    api.mainSiteState.marketItemValues = { '/items/ws': { 0: 1 } };
    pageWindow.localStorage = {
      getItem: (key) =>
        key === 'marketItemValues'
          ? JSON.stringify({ marketValuesVersion: 1, marketItemValues: { '/items/ws': { 0: 1 } } })
          : null,
    };

    api.initMainSiteBridge();
    await vi.waitFor(() => {
      expect(fetchCount).toBe(0);
    });
    expect(api.mainSiteState.marketItemValues['/items/ws']['0']).toBe(1);
  });

  it('启动链（#19）对照：官方估算缓存为空（冷启动）时仍触发合成兜底 fetch', async () => {
    const consoleStub = { log: vi.fn(), debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
    const { api, pageWindow } = loadScriptTestApi({
      console: consoleStub,
      mainSiteMode: true,
    });

    let fetchCount = 0;
    pageWindow.location = { hostname: 'www.milkywayidle.com' };
    pageWindow.fetch = () => {
      fetchCount += 1;
      return Promise.resolve({ ok: true, text: () => Promise.resolve('{}') });
    };

    // 冷启动：LS 无键（merge 返 false）+ 官方估算缓存为空 → 双守卫放行，补拉合成行情
    api.initMainSiteBridge();
    await vi.waitFor(() => {
      expect(fetchCount).toBe(1);
    });
  });
});

// The supplied copy-button JSON is profile-shaped; it is NOT proof of loadout_shared provenance.
describe('real loadout_shared import', () => {
  const fixture = () => JSON.parse(JSON.stringify(viewLoadoutFixture));
  function harness() {
    const ctx = loadScriptTestApi();
    return { ...ctx, send: createSocketHarness(ctx.api).dispatch };
  }
  function loadout() {
    const p = fixture();
    // Actual loadout dialog fields, with synthetic gear distinct from the personal profile.
    return {
      sharableCharacter: p.sharableCharacter,
      hasLoadout: true,
      actionTypeHrid: '/action_types/combat',
      wearableItemMap: {
        '/item_locations/off_hand': {
          characterID: 369965,
          itemLocationHrid: '/item_locations/off_hand',
          itemHrid: '/items/wooden_shield',
          enhancementLevel: 8,
        },
      },
      equippedAbilities: [p.equippedAbilities[0]],
      combatConsumables: [{ itemHrid: '/items/wisdom_coffee' }],
      abilityCombatTriggersMap: { '/abilities/fierce_aura': [] },
      consumableCombatTriggersMap: { '/items/wisdom_coffee': [] },
    };
  }
  it('socket regression: profile equipment must not override viewed loadout equipment', () => {
    const { api, send } = harness();
    send({ type: 'profile_shared', profile: fixture() });
    expect(api.buildViewLoadoutResponse('369965', 'BlackSheep3')).toBeNull();
    expect(api.buildTeamMemberResponse({ characterId: 369965, characterName: 'BlackSheep3' }).ok).toBe(false);
    send({ type: 'loadout_shared', loadout: loadout() });
    send({ type: 'profile_shared', profile: fixture() });
    const response = api.buildTeamMemberResponse({ characterId: 369965, characterName: 'BlackSheep3' });
    expect(response.ok).toBe(true);
    const { player } = importSoloConfig(JSON.stringify(response.payload), createEmptyPlayerConfig(1), {});
    expect(player.equipment.off_hand).toEqual({ itemHrid: '/items/wooden_shield', enhancementLevel: 8 });
    expect(player.equipment.weapon.itemHrid).toBe('');
    expect(player.abilities.filter((x) => x.abilityHrid)).toHaveLength(1);
    expect(player.food).toEqual(['', '', '']);
    expect(player.drinks).toEqual(['/items/wisdom_coffee', '', '']);
    expect(player.triggerMap).toEqual({
      ...loadout().abilityCombatTriggersMap,
      ...loadout().consumableCombatTriggersMap,
    });
    expect(player.houseRooms['/house_rooms/dining_room']).toBe(6);
    expect(player.guildBuffs['/guild_buffs/force_combat']).toBe(3);
    expect(player.achievements['/achievements/total_level_1500']).toBe(true);
  });
  it('uses standalone metadata when a genuine loadout message includes it', () => {
    const { api, send } = harness();
    send({ type: 'loadout_shared', loadout: { ...fixture(), ...loadout() } });
    expect(api.buildViewLoadoutResponse('369965', 'BlackSheep3').ok).toBe(true);
  });
  it('reports missing metadata and rejects the diagnostic export before mutation', () => {
    const { api, send } = harness();
    send({ type: 'loadout_shared', loadout: loadout() });
    const r = api.buildViewLoadoutResponse('369965', 'BlackSheep3');
    expect(r.ok).toBe(false);
    expect(r.message).toContain('资料');
    const copied = api.buildProfileExportPayload(api.mainSiteState.latestSharedProfile);
    expect(copied.currentCombatLoadout).toEqual(loadout());
    const fallback = createEmptyPlayerConfig(1);
    const before = JSON.stringify(fallback);
    expect(() => importSoloConfig(JSON.stringify(copied), fallback, {})).toThrow('缺少该角色');
    expect(JSON.stringify(fallback)).toBe(before);
  });
  it('keeps the copied snapshot tied to loadout_shared, not the stale profile', () => {
    const { api, send } = harness();
    send({ type: 'profile_shared', profile: fixture() });
    const button = { isConnected: true, _mwiTmProfileSnapshot: fixture(), remove: vi.fn() };
    api.mainSiteState.profileCopyButton = button;
    send({ type: 'loadout_shared', loadout: loadout() });
    const copied = api.buildProfileExportPayload(button._mwiTmProfileSnapshot);
    const { player } = importSoloConfig(JSON.stringify(copied), createEmptyPlayerConfig(1), {});
    expect(player.equipment.off_hand.enhancementLevel).toBe(8);
  });
  it('explicit no-loadout replaces cached loadout and permits personal profile fallback', () => {
    const { api, send } = harness();
    send({ type: 'profile_shared', profile: fixture() });
    send({ type: 'loadout_shared', loadout: loadout() });
    send({
      type: 'loadout_shared',
      loadout: { sharableCharacter: { id: 369965, name: 'BlackSheep3' }, hasLoadout: false },
    });
    const r = api.buildTeamMemberResponse({ characterId: 369965, characterName: 'BlackSheep3' });
    expect(r.ok).toBe(true);
    expect(r.payload.profile.currentCombatLoadout).toBeUndefined();
    expect(r.payload.profile.wearableItemMap).toEqual(fixture().wearableItemMap);
  });
  it('incomplete or noncombat loadout must not fall back to personal equipment', () => {
    for (const change of [{ equippedAbilities: undefined }, { actionTypeHrid: '/action_types/woodcutting' }]) {
      const { api, send } = harness();
      send({ type: 'profile_shared', profile: fixture() });
      send({ type: 'loadout_shared', loadout: { ...loadout(), ...change } });
      expect(api.buildTeamMemberResponse({ characterId: 369965, characterName: 'BlackSheep3' }).ok).toBe(false);
    }
  });
  it('matches identity, separates origins, ignores legacy guessed cache, and expires snapshots', () => {
    const { api, send, gmStore, sandboxWindow } = harness();
    send({ type: 'profile_shared', profile: fixture() });
    send({ type: 'loadout_shared', loadout: loadout() });
    expect(api.buildViewLoadoutResponse('999', 'BlackSheep3')).toBeNull();
    const origin = sandboxWindow.location.origin;
    sandboxWindow.location.origin = 'https://other.test';
    expect(api.buildViewLoadoutResponse('369965', 'BlackSheep3')).toBeNull();
    sandboxWindow.location.origin = origin;
    for (const [key, entries] of gmStore)
      if (key.startsWith('mwi.tm.import.viewLoadoutCache.v2:'))
        for (const entry of entries) entry.updatedAt -= api.VIEW_LOADOUT_MAX_AGE_MS + 1;
    expect(api.buildTeamMemberResponse({ characterId: 369965, characterName: 'BlackSheep3' }).ok).toBe(false);
  });
  it('replaces a previously valid build with an incomplete response rather than keeping stale gear', () => {
    const { api, send } = harness();
    send({ type: 'profile_shared', profile: fixture() });
    send({ type: 'loadout_shared', loadout: loadout() });
    const invalid = loadout();
    delete invalid.combatConsumables;
    send({ type: 'loadout_shared', loadout: invalid });
    expect(api.buildViewLoadoutResponse('369965', 'BlackSheep3').ok).toBe(false);
  });
  it('ignores the poisoned v1 cache when only personal data was captured', () => {
    const { api, gmStore, sandboxWindow } = harness();
    const entry = api.persistProfileCacheEntry(fixture());
    gmStore.set('mwi.tm.import.viewLoadoutCache.v1:' + sandboxWindow.location.origin, [entry]);
    expect(api.buildViewLoadoutResponse('369965', 'BlackSheep3')).toBeNull();
  });
  it('can use same-character live metadata without opening a personal page', () => {
    const { api, send } = harness();
    const p = fixture();
    api.captureCurrentCharacterState({
      type: 'init_character_data',
      character: { id: 369965, name: 'BlackSheep3' },
      characterSkills: p.characterSkills,
      characterHouseRoomMap: p.characterHouseRoomMap,
      characterAchievements: p.characterAchievements,
      guildBuffLevelMap: p.guildBuffLevelMap,
      characterItems: [],
      combatUnit: { combatAbilities: [] },
      actionTypeFoodSlotsMap: {},
      actionTypeDrinkSlotsMap: {},
    });
    send({ type: 'loadout_shared', loadout: loadout() });
    expect(api.buildViewLoadoutResponse('369965', 'BlackSheep3').ok).toBe(true);
  });
  it('never uses a same-name different-ID personal profile for metadata', () => {
    const { api, send } = harness();
    const wrong = fixture();
    wrong.sharableCharacter.id = 999;
    send({ type: 'profile_shared', profile: wrong });
    send({ type: 'loadout_shared', loadout: loadout() });
    expect(api.buildViewLoadoutResponse('369965', 'BlackSheep3').ok).toBe(false);
  });
});

describe('own party loadout auto selection', () => {
  const clone = (x) => JSON.parse(JSON.stringify(x));
  function saved(id = 42) {
    return {
      id,
      characterID: 369965,
      actionTypeHrid: '/action_types/combat',
      wearableMap: {
        '/item_locations/off_hand': `369965::/item_locations/off_hand::/items/wooden_shield::${id === 42 ? 8 : 9}`,
      },
      abilityMap: { 2: '/abilities/berserk' },
      foodItemHrids: [],
      drinkItemHrids: ['/items/wisdom_coffee'],
      abilityCombatTriggersMap: { '/abilities/berserk': [] },
      consumableCombatTriggersMap: { '/items/wisdom_coffee': [] },
    };
  }
  function party(id = 42) {
    return {
      party: { id: 5 },
      partySlotMap: {
        1: { characterID: 369965, characterLoadoutID: id, isReady: true },
        2: { characterID: 99, characterLoadoutID: 77 },
      },
      sharableCharacterMap: { 369965: { name: 'BlackSheep3' }, 99: { name: 'Teammate' } },
    };
  }
  function setup({ withParty = true, loadout = saved(), noCurrentSlots = false } = {}) {
    const ctx = loadScriptTestApi();
    const { dispatch: send } = createSocketHarness(ctx.api);
    const p = clone(viewLoadoutFixture);
    const init = {
      type: 'init_character_data',
      character: { id: 369965, name: 'BlackSheep3' },
      characterSkills: p.characterSkills,
      characterAbilities: p.equippedAbilities,
      characterItems: [
        {
          characterID: 369965,
          itemLocationHrid: '/item_locations/head',
          itemHrid: '/items/lumberjack_hat',
          enhancementLevel: 0,
        },
      ],
      combatUnit: { combatAbilities: [] },
      characterHouseRoomMap: p.characterHouseRoomMap,
      characterAchievements: p.characterAchievements,
      characterGuildBuffMap: { '/guild_buffs/force_combat': { level: 3 } },
      guildBuildingLevelMap: { '/guild_buildings/force_shrine': 3 },
      guildBuffLevelMap: p.guildBuffLevelMap,
      characterInfo: { labyrinthCombatDamageLevel: 4 },
      actionTypeFoodSlotsMap: {},
      actionTypeDrinkSlotsMap: {},
      abilityCombatTriggersMap: {},
      consumableCombatTriggersMap: {},
      characterLoadoutMap: { 42: loadout, 43: saved(43) },
      ...(withParty ? { partyInfo: party() } : {}),
    };
    if (noCurrentSlots)
      for (const key of [
        'actionTypeFoodSlotsMap',
        'actionTypeDrinkSlotsMap',
        'abilityCombatTriggersMap',
        'consumableCombatTriggersMap',
      ])
        delete init[key];
    send(init);
    const response = () =>
      ctx.api.buildTeamMemberResponse({ characterId: 369965, characterName: 'BlackSheep3', isCurrent: true });
    const imported = () => {
      const r = response();
      expect(r.ok).toBe(true);
      return importSoloConfig(JSON.stringify(r.payload), createEmptyPlayerConfig(1), {});
    };
    return { ...ctx, send, response, imported, init };
  }
  it('imports own selected party build without either profile or view-loadout message', () => {
    const { response, imported, api } = setup();
    expect(response().payload.currentCombatLoadout?.id).toBe(42);
    const result = imported();
    expect(result.player.equipment.off_hand).toEqual({ itemHrid: '/items/wooden_shield', enhancementLevel: 8 });
    expect(result.player.equipment.head.itemHrid).toBe('');
    expect(result.player.abilities.filter((x) => x.abilityHrid)).toEqual([
      { abilityHrid: '/abilities/berserk', level: 44 },
    ]);
    expect(result.player.food).toEqual(['', '', '']);
    expect(result.player.drinks).toEqual(['/items/wisdom_coffee', '', '']);
    expect(result.player.triggerMap).toEqual({
      ...saved().abilityCombatTriggersMap,
      ...saved().consumableCombatTriggersMap,
    });
    expect(result.player.houseRooms['/house_rooms/dining_room']).toBe(6);
    expect(result.player.achievements['/achievements/total_level_1500']).toBe(true);
    expect(result.simulationSettings.labyrinthUpgrades.damage).toBe(4);
    expect(api.buildCurrentCombatResponse('request').payload.currentCombatLoadout.id).toBe(42);
    // Enhancement/skilling continue using inventory, never the party combat build.
    const raw = api.buildCurrentMainSiteResponse('baseline');
    const base = importSoloConfig(JSON.stringify(raw.payload), createEmptyPlayerConfig(1), {});
    expect(result.player.guildBuffs).toEqual(base.player.guildBuffs);
    expect(raw.payload.currentCombatLoadout).toBeUndefined();
  });
  it('ignores party previews and stale gear, then follows party selection and loadout updates', () => {
    const { send, imported, response } = setup();
    send({
      type: 'loadout_shared',
      loadout: { ...clone(viewLoadoutFixture), hasLoadout: true, actionTypeHrid: '/action_types/combat' },
    });
    expect(imported().player.equipment.off_hand.enhancementLevel).toBe(8);
    send({ type: 'party_list_updated', partyInfo: party(43) });
    expect(response().payload.currentCombatLoadout.id).toBe(42);
    send({ type: 'party_updated', partyInfo: party(43) });
    expect(imported().player.equipment.off_hand.enhancementLevel).toBe(9);
    const next = saved(43);
    next.wearableMap['/item_locations/off_hand'] = '369965::/item_locations/off_hand::/items/wooden_shield::10';
    send({ type: 'loadouts_updated', characterLoadoutMap: { 43: next } });
    expect(imported().player.equipment.off_hand.enhancementLevel).toBe(10);
    // 清空选择或退出队伍后回到当前装备。
    send({ type: 'party_updated', partyInfo: party(0) });
    expect(response().payload.currentCombatLoadout).toBeUndefined();
    expect(response().payload.characterItems[0].itemHrid).toBe('/items/lumberjack_hat');
    send({ type: 'party_updated', partyInfo: null });
    expect(response().format).toBe('main-site-current-character');
  });
  it('reports missing/deleted or foreign selected builds without using current or viewed gear', () => {
    const { send, response } = setup();
    send({ type: 'party_updated', partyInfo: party(77) });
    expect(response().ok).toBe(false);
    send({ type: 'party_updated', partyInfo: party(42) });
    send({ type: 'loadouts_updated', characterLoadoutMap: { 42: { ...saved(), characterID: 99 } } });
    expect(response().ok).toBe(false);
  });
  it('does not depend on current equipped consumable and trigger snapshots', () => {
    const { imported } = setup({ noCurrentSlots: true });
    expect(imported().player.equipment.off_hand.enhancementLevel).toBe(8);
  });
  it('fails closed for incomplete selected loadout instead of mixing combat sources', () => {
    const bad = saved();
    delete bad.consumableCombatTriggersMap;
    const { response } = setup({ loadout: bad });
    expect(response().ok).toBe(false);
  });
  it('accepts explicitly empty slots and trigger maps as an empty complete build', () => {
    const { imported } = setup({
      loadout: {
        ...saved(),
        wearableMap: {},
        abilityMap: {},
        foodItemHrids: [],
        drinkItemHrids: [],
        abilityCombatTriggersMap: {},
        consumableCombatTriggersMap: {},
      },
    });
    const p = imported().player;
    expect(Object.values(p.equipment).every((x) => !x.itemHrid)).toBe(true);
    expect(p.abilities.every((x) => !x.abilityHrid)).toBe(true);
    expect(p.triggerMap).toEqual({});
  });
  it('updates learned ability levels independently of currently equipped skills', () => {
    const { send, imported } = setup();
    send({
      type: 'abilities_updated',
      endCharacterAbilities: [{ characterID: 369965, abilityHrid: '/abilities/berserk', level: 45 }],
    });
    expect(imported().player.abilities.find((x) => x.abilityHrid === '/abilities/berserk').level).toBe(45);
  });
  it('supports a one-member party and rejects a mismatched loadout ID', () => {
    const { send, response } = setup();
    const single = party();
    delete single.partySlotMap[2];
    send({ type: 'party_updated', partyInfo: single });
    expect(response().payload.currentCombatLoadout.id).toBe(42);
    send({ type: 'loadouts_updated', characterLoadoutMap: { 42: { ...saved(), id: 43 } } });
    expect(response().ok).toBe(false);
  });
  it('rejects missing learned ability levels before mutating simulator configuration', () => {
    const { send, response, init } = setup();
    send({ ...init, characterAbilities: [] });
    const existing = createEmptyPlayerConfig(1);
    const before = JSON.stringify(existing);
    expect(() => importSoloConfig(JSON.stringify(response().payload), existing, {})).toThrow('缺少技能');
    expect(JSON.stringify(existing)).toBe(before);
  });
  it('resets party selection on character switch and reconnect initialization', () => {
    const { send, api, init, response } = setup();
    send({ type: 'character_updated', character: { id: 99, name: 'Teammate' } });
    expect(api.buildCurrentCombatResponse('switched').payload?.currentCombatLoadout).toBeUndefined();
    const next = { ...init, partyInfo: null };
    send(next);
    expect(response().payload.currentCombatLoadout).toBeUndefined();
  });
});
