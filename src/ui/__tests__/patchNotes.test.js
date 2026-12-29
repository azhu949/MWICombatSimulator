import { afterEach, describe, expect, it, vi } from 'vitest';
import patchNoteCatalog from '../../../patchNote.json';
import {
  PATCH_NOTES_STORAGE_KEY,
  PATCH_NOTES_STORAGE_VERSION,
  PATCH_NOTE_SECTION_KEYS,
  getUnreadPatchNoteEntries,
  initializePatchNotesState,
  markPatchNoteEntriesAsRead,
  readPatchNotesState,
  resolvePatchNoteEntries,
} from '../patchNotes.js';

function createLocalStorageMock() {
  const store = new Map();
  return {
    getItem: vi.fn((key) => (store.has(key) ? store.get(key) : null)),
    setItem: vi.fn((key, value) => {
      store.set(key, String(value));
    }),
  };
}

function catalogSections(catalogValue, language) {
  const sections = {};
  for (const key of PATCH_NOTE_SECTION_KEYS) {
    const list = (catalogValue?.[key]?.[language] || []).map(String);
    if (list.length > 0) {
      sections[key] = list;
    }
  }
  return sections;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('patchNotes', () => {
  it('keeps the entire bilingual catalog in release order with legacy Chinese fallback', () => {
    const ids = Object.keys(patchNoteCatalog);
    const zh = resolvePatchNoteEntries(patchNoteCatalog, 'zh');
    const en = resolvePatchNoteEntries(patchNoteCatalog, 'en');
    expect(ids.length).toBeGreaterThan(0);
    expect(zh.map((entry) => entry.entryId)).toEqual(ids);
    expect(en.map((entry) => entry.entryId)).toEqual(ids);
    expect(en[0].label).toBe(patchNoteCatalog[ids[0]].label.en);
    expect(zh[0].label).toBe(patchNoteCatalog[ids[0]].label.zh);

    for (const [index, id] of ids.entries()) {
      const raw = patchNoteCatalog[id];
      const zhSections = catalogSections(raw, 'zh');
      const enSections = catalogSections(raw, 'en');
      expect(Object.keys(zhSections).length, id).toBeGreaterThan(0);
      expect(zh[index].sections, id).toEqual(zhSections);
      if (Object.keys(enSections).length) {
        expect(Object.keys(enSections), id).toEqual(Object.keys(zhSections));
        expect(en[index].sections, id).toEqual(enSections);
      } else {
        expect(en[index].sections, id).toEqual(zhSections);
      }
    }
  });

  it('resolves new-format, legacy fallback, and empty entries in source order', () => {
    const patchNotes = {
      '2026年3月26日（v1.0.8）': {
        label: {
          zh: ' 2026年3月26日（v1.0.8） ',
          en: ' March 26, 2026 (v1.0.8) ',
        },
        newFeatures: {
          zh: ['  新增说明  ', '', '   '],
          en: [' First feature '],
        },
        improvements: {
          zh: ['体验优化说明'],
          en: ['First improvement'],
        },
        bugFixes: {
          zh: ['缺陷修复说明'],
          en: ['First fix'],
        },
      },
      '2026年3月25日（v1.0.7）': [' 旧版纯数组说明 '],
      '2026年3月24日（v1.0.6）': {
        label: {
          zh: ' 2026年3月24日（v1.0.6） ',
        },
        improvements: {
          zh: [' 第四条 '],
        },
      },
      '2026年3月23日': {},
    };

    expect(resolvePatchNoteEntries(patchNotes, 'zh')).toEqual([
      {
        entryId: '2026年3月26日（v1.0.8）',
        label: '2026年3月26日（v1.0.8）',
        sections: {
          newFeatures: ['新增说明'],
          improvements: ['体验优化说明'],
          bugFixes: ['缺陷修复说明'],
        },
      },
      {
        entryId: '2026年3月25日（v1.0.7）',
        label: '2026年3月25日（v1.0.7）',
        sections: {
          improvements: ['旧版纯数组说明'],
        },
      },
      {
        entryId: '2026年3月24日（v1.0.6）',
        label: '2026年3月24日（v1.0.6）',
        sections: {
          improvements: ['第四条'],
        },
      },
      {
        entryId: '2026年3月23日',
        label: '2026年3月23日',
        sections: {},
      },
    ]);
    const en = resolvePatchNoteEntries(patchNotes, 'en');
    expect(en[0].label).toBe('March 26, 2026 (v1.0.8)');
    expect(en[0].sections.newFeatures).toEqual(['First feature']);
    expect(en[2].label).toBe('2026年3月24日（v1.0.6）');
    expect(en[2].sections.improvements).toEqual(['第四条']);
  });

  it('merges legacy notes into improvements when section keys and notes coexist', () => {
    const patchNotes = {
      '2026年3月26日（v1.0.8）': {
        label: '2026年3月26日（v1.0.8）',
        newFeatures: {
          zh: ['新增说明'],
        },
        improvements: {
          zh: ['体验优化说明'],
        },
        notes: {
          zh: ['旧版补充说明'],
        },
      },
      '2026年3月25日（v1.0.7）': {
        label: '2026年3月25日（v1.0.7）',
        notes: ['纯 notes 兜底说明'],
      },
    };

    expect(resolvePatchNoteEntries(patchNotes, 'zh')).toEqual([
      {
        entryId: '2026年3月26日（v1.0.8）',
        label: '2026年3月26日（v1.0.8）',
        sections: {
          newFeatures: ['新增说明'],
          improvements: ['体验优化说明', '旧版补充说明'],
        },
      },
      {
        entryId: '2026年3月25日（v1.0.7）',
        label: '2026年3月25日（v1.0.7）',
        sections: {
          improvements: ['纯 notes 兜底说明'],
        },
      },
    ]);
  });

  it('keeps previously stored read ids stable against the new sections shape', () => {
    const storage = createLocalStorageMock();
    storage.setItem(
      PATCH_NOTES_STORAGE_KEY,
      JSON.stringify({
        version: PATCH_NOTES_STORAGE_VERSION,
        readEntryIds: ['2026年3月25日（v1.0.7）', '2026年3月24日'],
        initializedAt: 100,
        updatedAt: 100,
      }),
    );

    const entries = resolvePatchNoteEntries({
      '2026年3月26日（v1.0.8）': {
        newFeatures: { zh: ['最新'] },
        improvements: { zh: ['优化一'] },
      },
      '2026年3月25日（v1.0.7）': {
        improvements: { zh: ['第一条'] },
      },
      '2026年3月24日': {
        improvements: { zh: ['第二条'] },
      },
    });

    expect(
      getUnreadPatchNoteEntries({
        entries,
        storage,
      }),
    ).toEqual([
      {
        entryId: '2026年3月26日（v1.0.8）',
        label: '2026年3月26日（v1.0.8）',
        sections: {
          newFeatures: ['最新'],
          improvements: ['优化一'],
        },
      },
    ]);
  });

  it('resolves raw bilingual sections instead of dropping them when entries arrive as an array', () => {
    const storage = createLocalStorageMock();
    storage.setItem(
      PATCH_NOTES_STORAGE_KEY,
      JSON.stringify({
        version: PATCH_NOTES_STORAGE_VERSION,
        readEntryIds: [],
        initializedAt: 100,
        updatedAt: 100,
      }),
    );

    // 数组入参路径：sections 以「原始 catalog 形态」（按语言分组）传入，
    // 应被本地化解析，而非被 normalizePatchNoteList 判为非数组静默丢弃。
    const entries = [
      {
        entryId: '2026年3月26日（v1.0.8）',
        label: '2026年3月26日（v1.0.8）',
        sections: {
          newFeatures: { zh: ['新增说明'], en: ['First feature'] },
        },
      },
    ];

    const unread = getUnreadPatchNoteEntries({ entries, storage });
    expect(unread).toHaveLength(1);
    expect(unread[0].sections).toEqual({ newFeatures: ['新增说明'] });
  });

  it('keeps read-state matching stable when the patch note language changes', () => {
    const storage = createLocalStorageMock();
    vi.spyOn(Date, 'now').mockReturnValue(333);
    const patchNotes = {
      '2026年3月26日（v1.0.8）': {
        label: {
          zh: '2026年3月26日（v1.0.8）',
          en: 'March 26, 2026 (v1.0.8)',
        },
        newFeatures: {
          zh: ['第一条'],
          en: ['First note'],
        },
      },
      '2026年3月25日（v1.0.7）': {
        label: {
          zh: '2026年3月25日（v1.0.7）',
          en: 'March 25, 2026 (v1.0.7)',
        },
        improvements: {
          zh: ['第二条'],
          en: ['Second note'],
        },
      },
    };
    const zhEntries = resolvePatchNoteEntries(patchNotes, 'zh');
    const enEntries = resolvePatchNoteEntries(patchNotes, 'en');

    expect(enEntries.map((entry) => entry.entryId)).toEqual(zhEntries.map((entry) => entry.entryId));

    const state = initializePatchNotesState({
      entries: zhEntries,
      storage,
    });
    expect(state.readEntryIds).toEqual(['2026年3月26日（v1.0.8）', '2026年3月25日（v1.0.7）']);
    expect(JSON.parse(storage.getItem(PATCH_NOTES_STORAGE_KEY))).toEqual(state);

    expect(
      getUnreadPatchNoteEntries({
        entries: enEntries,
        storage,
      }),
    ).toEqual([]);
  });

  it('marks unread entries as read without dropping older read ids', () => {
    const storage = createLocalStorageMock();
    vi.spyOn(Date, 'now').mockReturnValue(456789);

    storage.setItem(
      PATCH_NOTES_STORAGE_KEY,
      JSON.stringify({
        version: PATCH_NOTES_STORAGE_VERSION,
        readEntryIds: ['2026年3月25日（v1.0.7）'],
        initializedAt: 111,
        updatedAt: 222,
      }),
    );

    const ok = markPatchNoteEntriesAsRead({
      entryIds: ['2026年3月26日（v1.0.8）', '', '2026年3月26日（v1.0.8）'],
      storage,
    });

    expect(ok).toBe(true);
    expect(JSON.parse(storage.getItem(PATCH_NOTES_STORAGE_KEY))).toEqual({
      version: PATCH_NOTES_STORAGE_VERSION,
      readEntryIds: ['2026年3月25日（v1.0.7）', '2026年3月26日（v1.0.8）'],
      initializedAt: 111,
      updatedAt: 456789,
    });
  });

  it('re-initializes invalid storage payloads into a recoverable baseline state', () => {
    const storage = createLocalStorageMock();
    vi.spyOn(Date, 'now').mockReturnValue(999);
    const entries = resolvePatchNoteEntries({
      '2026年3月25日（v1.0.7）': {
        improvements: { zh: ['第一条'] },
      },
    });

    storage.setItem(PATCH_NOTES_STORAGE_KEY, '{not-json');

    const state = initializePatchNotesState({
      entries,
      storage,
    });

    expect(readPatchNotesState(storage)).toEqual(state);
    expect(state).toEqual({
      version: PATCH_NOTES_STORAGE_VERSION,
      readEntryIds: ['2026年3月25日（v1.0.7）'],
      initializedAt: 999,
      updatedAt: 999,
    });
    expect(
      getUnreadPatchNoteEntries({
        entries,
        storage,
      }),
    ).toEqual([]);
  });

  it('keeps storage untouched until entries resolve, then writes the baseline exactly once', () => {
    const storage = createLocalStorageMock();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    // 未传 entries：静默降级——返回默认状态且不写持久化，避免留下 readEntryIds: [] 的毒基线。
    expect(initializePatchNotesState({ storage })).toEqual({
      version: PATCH_NOTES_STORAGE_VERSION,
      readEntryIds: [],
      initializedAt: 0,
      updatedAt: 0,
    });
    // 显式空数组：语义同上。
    expect(initializePatchNotesState({ entries: [], storage })).toEqual({
      version: PATCH_NOTES_STORAGE_VERSION,
      readEntryIds: [],
      initializedAt: 0,
      updatedAt: 0,
    });
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(storage.getItem(PATCH_NOTES_STORAGE_KEY)).toBeNull();

    // 空 entries 下 getUnread 同样既不初始化也不写持久化，直接返回空数组。
    expect(getUnreadPatchNoteEntries({ storage })).toEqual([]);
    expect(storage.setItem).not.toHaveBeenCalled();

    // vitest 默认 mode=test ⇒ import.meta.env.DEV 恒为 true（与 queueUpgradeCost 开发期护栏同理，
    // 该处 keyContract 测试亦对 DEV 分支做无条件断言）；因此本断言锁定「误用必须留下显式信号」。
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('[patchNotes] initializePatchNotesState skipped'));
    warnSpy.mockRestore();

    // 随后补传非空 entries：基线正常写出，证明此前未残留任何状态。
    vi.spyOn(Date, 'now').mockReturnValue(777);
    const entries = resolvePatchNoteEntries({
      '2026年3月25日（v1.0.7）': {
        improvements: { zh: ['第一条'] },
      },
    });

    const baseline = initializePatchNotesState({ entries, storage });
    expect(baseline).toEqual({
      version: PATCH_NOTES_STORAGE_VERSION,
      readEntryIds: ['2026年3月25日（v1.0.7）'],
      initializedAt: 777,
      updatedAt: 777,
    });
    expect(JSON.parse(storage.getItem(PATCH_NOTES_STORAGE_KEY))).toEqual(baseline);
    expect(getUnreadPatchNoteEntries({ entries, storage })).toEqual([]);
  });
});
