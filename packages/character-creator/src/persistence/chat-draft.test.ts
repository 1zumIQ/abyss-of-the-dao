import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { createOpeningDraft } from '@daoyuan/domain/opening/draft';
import { getOpeningCardIdentity, validateOpeningRandomState } from '@daoyuan/card-data/opening';
import { decodeFrozenBytes, safeDecodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { OpeningStorageError, createOpeningDraftStore, openingDraftKey } from './chat-draft';
import { createOpeningRecoveryStore } from './opening-recovery';
import { decodeOpeningPresetImport, readLegacyOpeningPresets } from './legacy-presets';
import type { CreatorMessageKey } from '../i18n';
import { openingChatDraftCodec, openingCompletionCodec, openingOwnershipCodec, openingReplyReceiptCodec, openingSetupReceiptCodec } from './contracts';
import rawPendingV52 from './fixtures/chat-draft-v1-pending-5.2.0.json';
import rawPendingV53 from './fixtures/chat-draft-v1-pending-5.3.0.json';
import rawPendingV3 from './fixtures/chat-draft-v3-pending-5.3.0.json';

const target = { avatar: 'same-name:card.png', chatId: 'chat:one' };
/** Storage failures are identified by their code; a draft the schema rejects keeps the Zod error as its cause. */
const storageFailure = (code: OpeningStorageError['code']) => expect.objectContaining({ code });
const schemaRejected = expect.objectContaining({ code: 'corrupt', cause: expect.objectContaining({ name: 'ZodError' }) });
const presetFailure = (key: CreatorMessageKey) => expect.objectContaining({ key });
afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('chat-scoped drafts and read-only legacy import', () => {
  it.each([rawPendingV52, rawPendingV53])('reads frozen v1 pending for $data.pending.target.coreVersion without rewriting stored bytes', (fixture) => {
    const raw = JSON.stringify(fixture);
    localStorage.setItem(openingDraftKey(target), raw);
    const store = createOpeningDraftStore(localStorage, target);
    const restored = store.load()!;
    const expected = structuredClone(fixture.data);
    Reflect.deleteProperty(expected.pending.target, 'cardManifestHash');
    Reflect.deleteProperty(expected.pending.baseline, 'worldbook');
    Reflect.deleteProperty(expected.pending.baseline, 'worldbookHash');
    expect(restored).toMatchObject(expected);
    const pending = restored.pending!;
    expect(pending.target).not.toHaveProperty('cardManifestHash');
    // Golden UTF-8 output from the historical JSON formatter.
    expect(createHash('sha256').update(pending.settingEntries[0]!.content).digest('hex')).toBe(
      pending.target.coreVersion === '5.2.0'
        ? '1b272aa4adcfbc04d2b55cae43b58d517320c0943132afddaee222c3c1826819'
        : 'ddf03ab426155c9958db476a614c41135800829c128dc49087ded849dfc81a32',
    );
    expect(getOpeningCardIdentity(pending.target.characterName)).toMatchObject({ coreVersion: pending.target.coreVersion });
    expect(validateOpeningRandomState(pending.target.coreVersion, pending.values)).toEqual([]);
    expect(store.raw()).toBe(raw);
    store.save(restored);
    expect(JSON.parse(store.raw()!)).toEqual({ schemaVersion: 4, data: restored });
    expect(createOpeningDraftStore(localStorage, target).load()).toEqual(restored);
  });
  it.each([undefined, null, 42, 'sha256:invalid'])('rejects an invalid shipped v1 hash (%s) before normalization', (cardManifestHash) => {
    const fixture = structuredClone(rawPendingV53);
    Object.assign(fixture.data.pending.target, { cardManifestHash });
    const raw = JSON.stringify(fixture);
    localStorage.setItem(openingDraftKey(target), raw);
    const store = createOpeningDraftStore(localStorage, target);
    expect(() => store.load()).toThrow(schemaRejected);
    expect(() => store.save({ values: createOpeningDraft(), step: 0, pending: null })).toThrow(storageFailure('corrupt'));
    expect(store.raw()).toBe(raw);
  });
  it('retains shipped v1 pending ownership and baseline checks', () => {
    const fixture = structuredClone(rawPendingV53);
    fixture.data.pending.worldbookName = '其它世界书';
    localStorage.setItem(openingDraftKey(target), JSON.stringify(fixture));
    expect(() => createOpeningDraftStore(localStorage, target).load()).toThrow(schemaRejected);
    fixture.data.pending.worldbookName = rawPendingV53.data.pending.worldbookName;
    Object.assign(fixture.data.pending.baseline, { worldbookName: null });
    localStorage.setItem(openingDraftKey(target), JSON.stringify(fixture));
    expect(() => createOpeningDraftStore(localStorage, target).load()).toThrow(schemaRejected);
  });
  it('reads a v1 draft without pending and writes only v4 on the next save', () => {
    const data = { values: createOpeningDraft(), step: 2, pending: null };
    const raw = JSON.stringify({ schemaVersion: 1, data });
    localStorage.setItem(openingDraftKey(target), raw);
    const store = createOpeningDraftStore(localStorage, target);
    expect(store.load()).toEqual(data);
    expect(store.raw()).toBe(raw);
    store.save(data);
    expect(JSON.parse(store.raw()!)).toEqual({ schemaVersion: 4, data });
  });
  it('reads frozen shipped v4 bytes and saves them back unchanged', () => {
    const raw = '{"data":{"pending":null,"step":3,"values":{"companions":[],"mode":"simple","opening":{"kind":"fixed","text":"晨光照进山门。"},'
      + '"protagonist":{"appearance":"","fortunes":[],"gender":"","identity":"游方散修","name":"青禾","race":"人族","realm":"凡人（DC:0）","spiritRoot":"","techniques":[]},'
      + '"random":{"candidates":[],"cheat":false,"customSelection":false,"ero":false,"fortuneRolls":0,"heavy":false,"selected":[],"spiritRootResult":null,"spiritRootRolls":0}}},"schemaVersion":4}';
    localStorage.setItem(openingDraftKey(target), raw);
    const store = createOpeningDraftStore(localStorage, target);
    const restored = store.load()!;
    expect(restored).toMatchObject({ step: 3, values: { opening: { kind: 'fixed', text: '晨光照进山门。' }, protagonist: { identity: '游方散修' } } });
    store.save(restored);
    expect(store.raw()).toBe(raw);
  });
  it('saves a fixed first turn that breaks the format rules as v5, which v4 cannot hold', () => {
    const values = createOpeningDraft(); values.protagonist.identity = '游方散修';
    values.opening = { kind: 'fixed', text: '<p>A traveler reaches the gate.</p>' };
    const data = { values, step: 3, pending: null };
    createOpeningDraftStore(localStorage, target).save(data);
    const stored: unknown = JSON.parse(localStorage.getItem(openingDraftKey(target))!);
    expect(stored).toEqual({ schemaVersion: 5, data });
    expect(openingChatDraftCodec.safeDecode({ ...stored as object, schemaVersion: 4 }).success).toBe(false);
    expect(createOpeningDraftStore(localStorage, target).load()).toEqual(data);
  });
  it('rejects a future envelope even with otherwise valid pending data', () => {
    const raw = JSON.stringify({ ...rawPendingV53, schemaVersion: openingChatDraftCodec.schemaVersion + 1 });
    localStorage.setItem(openingDraftKey(target), raw);
    const store = createOpeningDraftStore(localStorage, target);
    expect(() => store.load()).toThrow(storageFailure('future'));
    expect(() => store.save({ values: createOpeningDraft(), step: 0, pending: null })).toThrow(storageFailure('future'));
    expect(store.raw()).toBe(raw);
  });
  it('accepts v2 extension metadata without retaining it in the chat identity', () => {
    const data = openingChatDraftCodec.decode(rawPendingV53).data;
    const raw = JSON.stringify({ schemaVersion: 2, extension: true, data: {
      ...data, extension: true,
      pending: { ...data.pending, target: { ...data.pending!.target, extension: true } },
    } });
    localStorage.setItem(openingDraftKey(target), raw);
    const store = createOpeningDraftStore(localStorage, target);
    const restored = store.load()!;
    expect(restored.pending?.target).toEqual(data.pending!.target);
    expect(restored.pending?.settingEntries[0]?.content).toContain('本聊天开局设定（人物事实）');
    expect(restored.pending?.firstText).toBe(data.pending!.firstText);
    expect(store.raw()).toBe(raw);
  });
  it('retains legacy MVU replacement semantics when v2 pending is saved by v4', () => {
    const data = openingChatDraftCodec.decode(rawPendingV53).data;
    const pending = { ...data.pending!, mvu: undefined };
    const restored = openingChatDraftCodec.decode({ schemaVersion: 2, data: { ...data, pending } }).data;
    expect(restored.pending?.mvu).toBeNull();
    expect(openingChatDraftCodec.decode(openingChatDraftCodec.encode(restored)).data).toEqual(restored);
  });
  it('reads frozen shipped v2 bytes and preserves stored setting entries verbatim', () => {
    // Frozen bytes of the shipped v2 writer: the pending block drops the v1
    // cardManifestHash/baseline snapshot fields and persists settingEntries;
    // the v2 reader must keep the stored prose instead of rebuilding it and
    // fill the post-v2 mvu field as null (schema-evolution.md §7.2).
    const frozenV2PendingBytes = JSON.stringify({
      schemaVersion: 2,
      data: {
        values: rawPendingV53.data.values,
        step: 4,
        pending: {
          attemptId: '1418445e-2430-487f-a990-f92439be774c',
          values: rawPendingV53.data.pending.values,
          target: {
            avatar: 'same-name:card.png',
            chatId: 'chat:one',
            characterName: '《道渊》v5.3',
            coreVersion: '5.3.0',
            messageId: 0,
            swipeId: 1,
          },
          baseline: { message: { mes: '[重塑仙缘]', is_user: false }, worldbookName: '共享原书' },
          settingEntries: [{ comment: '开局设定', content: '自定义已存设定文本（v2 存档原文）' }],
          firstText: '晨光映入山门，你踏上新的旅途。',
          worldbookName: '道渊开局 · 1418445e-2430-487f-a990-f92439be774c',
        },
      },
    });
    const restored = decodeFrozenBytes(openingChatDraftCodec, frozenV2PendingBytes).data;
    expect(restored.step).toBe(4);
    expect(restored.pending?.mvu).toBeNull();
    expect(restored.pending?.settingEntries).toEqual([
      { comment: '开局设定', content: '自定义已存设定文本（v2 存档原文）' },
    ]);
    expect(restored.pending?.baseline).toEqual({
      message: { mes: '[重塑仙缘]', is_user: false },
      worldbookName: '共享原书',
    });
  });
  it('reads frozen v3 pending as a single-message attempt without recalculating MVU', () => {
    const raw = JSON.stringify(rawPendingV3);
    localStorage.setItem(openingDraftKey(target), raw);
    const store = createOpeningDraftStore(localStorage, target);
    const restored = store.load()!;
    expect(restored.pending).toEqual({ ...rawPendingV3.data.pending, layout: 'single-message' });
    expect(store.raw()).toBe(raw);
    store.save(restored);
    expect(JSON.parse(store.raw()!)).toEqual({ schemaVersion: 4, data: restored });
  });
  it.each([null, '新的首轮正文。'])('roundtrips a two-message attempt with firstText=%s', (firstText) => {
    const previous = openingChatDraftCodec.decode(rawPendingV3).data;
    const data = {
      ...previous,
      pending: { ...previous.pending!, layout: 'two-message' as const, mvu: previous.pending!.mvu!,
        firstText, setupText: '【开局资料】\n姓名：青禾' },
    };
    const store = createOpeningDraftStore(localStorage, target);
    store.load(); store.save(data);
    expect(JSON.parse(store.raw()!)).toEqual({ schemaVersion: 4, data });
    expect(createOpeningDraftStore(localStorage, target).load()).toEqual(data);
  });
  it('preserves setup text larger than the independent first-reply limit', () => {
    const previous = openingChatDraftCodec.decode(rawPendingV3).data;
    const setupText = `【开局资料】\n${'甲'.repeat(32768)}\n${'乙'.repeat(32768)}`;
    const data = { ...previous, pending: { ...previous.pending!, layout: 'two-message' as const,
      mvu: previous.pending!.mvu!, firstText: null, setupText } };
    const store = createOpeningDraftStore(localStorage, target);
    store.load(); store.save(data);
    expect(createOpeningDraftStore(localStorage, target).load()?.pending).toEqual(data.pending);
  });
  it('rejects incomplete historical pending instead of interpreting it as a new attempt', () => {
    expect(openingChatDraftCodec.safeDecode({ ...rawPendingV3, data: {
      ...rawPendingV3.data, pending: { ...rawPendingV3.data.pending, firstText: null },
    } }).success).toBe(false);
    expect(openingChatDraftCodec.safeDecode({ schemaVersion: 4, data: {
      ...rawPendingV3.data, pending: { ...rawPendingV3.data.pending, layout: 'two-message',
        firstText: null, setupText: '开局资料', mvu: null },
    } }).success).toBe(false);
  });
  it('prevents a stale store from overwriting a concurrently updated draft', () => {
    const key = openingDraftKey(target);
    localStorage.setItem(key, JSON.stringify(rawPendingV53));
    const stale = createOpeningDraftStore(localStorage, target); const previous = stale.load()!;
    const current = createOpeningDraftStore(localStorage, target); const next = current.load()!;
    next.values.protagonist.name = '另一窗口的角色'; current.save(next);
    expect(() => stale.save(previous)).toThrow(storageFailure('conflict'));
  });
  it.each(['5.1.0', '5.4.1', '6.0.0'])('preserves raw v1 pending while rejecting unsupported core %s', (coreVersion) => {
    const fixture = structuredClone(rawPendingV53);
    fixture.data.pending.target.coreVersion = coreVersion;
    const raw = JSON.stringify(fixture);
    localStorage.setItem(openingDraftKey(target), raw);
    const store = createOpeningDraftStore(localStorage, target);
    expect(() => store.load()).toThrow(schemaRejected);
    expect(store.raw()).toBe(raw);
  });
  it('roundtrips local random state and isolates encoded card/chat tuples', () => {
    const first = createOpeningDraftStore(localStorage, target);
    expect(first.load()).toBeNull();
    const values = createOpeningDraft('normal'); values.random.spiritRootRolls = 2;
    first.save({ values, step: 3, pending: null });
    expect(createOpeningDraftStore(localStorage, target).load()).toEqual({ values, step: 3, pending: null });
    expect(createOpeningDraftStore(localStorage, { ...target, chatId: 'other' }).load()).toBeNull();
    expect(openingDraftKey({ avatar: 'a:b', chatId: 'c' })).not.toBe(openingDraftKey({ avatar: 'a', chatId: 'b:c' }));
  });
  it.each(['{invalid', '{"schemaVersion":2,"data":{}}'])('preserves unreadable raw data until explicit reset', (raw) => {
    localStorage.setItem(openingDraftKey(target), raw);
    const store = createOpeningDraftStore(localStorage, target);
    expect(() => store.load()).toThrow(storageFailure('corrupt'));
    expect(() => store.save({ values: createOpeningDraft(), step: 0, pending: null })).toThrow(storageFailure('corrupt'));
    expect(store.raw()).toBe(raw);
    store.reset(); store.save({ values: createOpeningDraft(), step: 0, pending: null });
    expect(store.load()?.step).toBe(0);
  });
  it('requires explicit reload after another tab updates the same key', () => {
    const first = createOpeningDraftStore(localStorage, target); first.load();
    const second = createOpeningDraftStore(localStorage, target); second.load();
    second.save({ values: createOpeningDraft(), step: 2, pending: null });
    expect(() => first.save({ values: createOpeningDraft(), step: 0, pending: null })).toThrow(storageFailure('conflict'));
    expect(first.load()?.step).toBe(2);
  });
  it('refuses to reset a draft another window replaced after this one read it', () => {
    const first = createOpeningDraftStore(localStorage, target); first.load();
    const second = createOpeningDraftStore(localStorage, target); second.load();
    second.save({ values: createOpeningDraft(), step: 2, pending: null });
    expect(() => first.reset()).toThrow(storageFailure('conflict'));
    expect(createOpeningDraftStore(localStorage, target).load()?.step).toBe(2);
  });
  it('reads the original form\'s blank companion as absent and keeps separately drawn fortunes', () => {
    const blank = Object.fromEntries(['companionName', 'companionGender', 'companionRace', 'companionAppearance', 'companionClothing',
      'companionClass', 'companionPersonality', 'companionAge', 'companionAbilities', 'companionBackstory'].map((key) => [key, '']));
    const [preset] = decodeOpeningPresetImport(JSON.stringify({ currentMode: 'normal', charName: '青禾', ...blank,
      fortuneNameDisplay: '【天缘】 & 【福泽】', charFortune: '缘法深厚\n\n福泽绵长', customFortunes: [] }));
    expect(preset).toMatchObject({ scope: 'complete', values: { mode: 'normal', protagonist: {
      fortunes: [{ name: '天缘', description: '缘法深厚' }, { name: '福泽', description: '福泽绵长' }] } } });
    expect(preset!.values).not.toHaveProperty('companion');
  });
  it('lets custom fortunes replace the drawn ones, as the original card did', () => {
    const [preset] = decodeOpeningPresetImport(JSON.stringify({ charName: '青禾', fortuneNameDisplay: '【天缘】', charFortune: '缘法深厚',
      customFortunes: [{ name: '', desc: '自拟气运' }, { name: '  ', desc: '  ' }] }));
    expect(preset?.values.protagonist?.fortunes).toEqual([{ name: '未名气运', description: '自拟气运' }]);
  });
  it('recovers each usable save from a large legacy archive with an unusable one', () => {
    const archive: Record<string, unknown> = Object.fromEntries(Array.from({ length: 65 }, (_, index) => [`存档${index}`, { charName: `角色${index}` }]));
    archive.重复气运 = { charName: '甲', customFortunes: [{ name: '天缘', desc: '' }, { name: '天缘', desc: '' }] };
    const presets = decodeOpeningPresetImport(JSON.stringify(archive));
    expect(presets).toHaveLength(65);
    expect(presets.map((preset) => preset.displayName)).not.toContain('重复气运');
  });
  it('reports a chat draft backup as a backup, not as a newer preset', () => {
    const store = createOpeningDraftStore(localStorage, target); store.load();
    store.save({ values: createOpeningDraft(), step: 1, pending: null });
    expect(() => decodeOpeningPresetImport(store.raw()!))
      .toThrow(presetFailure('This file is a chat draft backup, not a preset. It cannot be imported here; keep it to recover the draft.'));
  });
  it('maps old fields through the shared domain mapper without modifying the old key or granting draws', () => {
    const raw = JSON.stringify({ 玉简: { currentMode: 'normal', charName: '青禾', charTechnique: '一整段功法全文',
      hardModeSpiritRootValue: '天灵根', companionName: '明月', companionClass: '筑基初期', customFortuneName: '天缘', customFortuneDesc: '缘法深厚' } });
    localStorage.setItem('daoyuanCharacterPresets', raw);
    const result = readLegacyOpeningPresets(localStorage);
    expect(result.warning).toBeNull();
    expect(result.presets[0]?.values.protagonist?.techniques).toEqual([{ name: '自定义功法', description: '一整段功法全文' }]);
    expect(result.presets[0]?.values.companions?.[0]?.realm).toBe('筑基初期');
    expect(result.presets[0]?.values).not.toHaveProperty('random');
    expect(localStorage.getItem('daoyuanCharacterPresets')).toBe(raw);
  });
  it('rejects future envelopes even when old-looking fields are present', () => {
    expect(() => decodeOpeningPresetImport('{"schemaVersion":20,"charName":"青禾"}'))
      .toThrow(presetFailure('This preset file is from a newer version. Update the creator to import it.'));
  });
});

describe('shipped opening ownership bytes', () => {
  it('normalizes frozen v1 completion and writes explicit layout in v2', () => {
    const raw = '{"schemaVersion":1,"data":{"attemptId":"01890d57-02d8-4cc1-98a1-123456789abc","worldbookName":"道渊开局 · 01890d57-02d8-4cc1-98a1-123456789abc"}}';
    const completion = decodeFrozenBytes(openingCompletionCodec, raw).data;
    expect(completion.layout).toBe('single-message');
    expect(openingCompletionCodec.encode(completion)).toEqual({ schemaVersion: 2, data: completion });
    const current = { ...completion, layout: 'two-message' as const };
    expect(openingCompletionCodec.decode(openingCompletionCodec.encode(current)).data).toEqual(current);
    expect(safeDecodeFrozenBytes(openingCompletionCodec, raw.replace('"schemaVersion":1', '"schemaVersion":3')).success).toBe(false);
  });
  it.each([openingSetupReceiptCodec, openingReplyReceiptCodec])('roundtrips independent stage receipts', (codec) => {
    const data = { attemptId: '01890d57-02d8-4cc1-98a1-123456789abc', worldbookName: '道渊开局 · 01890d57-02d8-4cc1-98a1-123456789abc' };
    expect(codec.decode(codec.encode(data))).toEqual({ schemaVersion: 1, data });
    expect(codec.safeDecode({ schemaVersion: 2, data }).success).toBe(false);
  });
  it('reads frozen shipped entry ownership and rejects unknown versions', () => {
    const frozenShippedOwnershipEnvelope = '{"schemaVersion":1,"data":{"attemptId":"01890d57-02d8-4cc1-98a1-123456789abc","avatar":"same-name:card.png","chatId":"chat:one","retainedHash":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","settingHash":"sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}}';
    expect(decodeFrozenBytes(openingOwnershipCodec, frozenShippedOwnershipEnvelope)).toEqual({
      schemaVersion: 1,
      data: {
        attemptId: '01890d57-02d8-4cc1-98a1-123456789abc',
        avatar: 'same-name:card.png',
        chatId: 'chat:one',
        retainedHash: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
        settingHash: 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      },
    });
    expect(safeDecodeFrozenBytes(
      openingOwnershipCodec,
      frozenShippedOwnershipEnvelope.replace('"schemaVersion":1', '"schemaVersion":2'),
    ).success).toBe(false);
  });
});

describe('draft storage failure evidence', () => {
  const draft = () => ({ values: createOpeningDraft(), step: 1, pending: null });
  function caught(action: () => unknown): OpeningStorageError {
    try { action(); } catch (error) { if (error instanceof OpeningStorageError) return error; throw error; }
    throw new Error('Expected a storage failure.');
  }
  it('keeps the browser exception when storage cannot be read or reset', () => {
    const denied = new DOMException('Access denied', 'SecurityError');
    const storage = { ...localStorage, getItem: () => { throw denied; }, removeItem: () => { throw denied; } } as unknown as Storage;
    const store = createOpeningDraftStore(storage, target);
    expect(caught(() => store.load())).toMatchObject({ code: 'unavailable', cause: denied });
    expect(caught(() => store.save(draft()))).toMatchObject({ code: 'unavailable' });
    expect(caught(() => store.reset())).toMatchObject({ code: 'unavailable', cause: denied });
  });
  it('keeps the parse and schema causes of unreadable drafts and cites them when saving', () => {
    localStorage.setItem(openingDraftKey(target), '{not json');
    const store = createOpeningDraftStore(localStorage, target);
    const corrupt = caught(() => store.load());
    expect(corrupt).toMatchObject({ code: 'corrupt' });
    expect(corrupt.cause).toBeInstanceOf(SyntaxError);
    expect(caught(() => store.save(draft()))).toMatchObject({ code: 'corrupt', cause: corrupt });
    expect(store.raw()).toBe('{not json');

    localStorage.setItem(openingDraftKey(target), JSON.stringify({ schemaVersion: openingChatDraftCodec.schemaVersion + 1, data: {} }));
    const future = caught(() => store.load());
    expect(future).toMatchObject({ code: 'future' });
    expect(future.cause).toMatchObject({ name: 'ZodError' });
    expect(caught(() => store.save(draft()))).toMatchObject({ code: 'future', cause: future });
  });
  it('reports an accepted write without a matching readback as unconfirmed, not as unsaved', () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, `${value} `); },
      removeItem: (key: string) => { values.delete(key); },
    } as unknown as Storage;
    const store = createOpeningDraftStore(storage, target);
    store.load();
    const unconfirmed = caught(() => store.save(draft()));
    expect(unconfirmed).toMatchObject({ code: 'unconfirmed' });
    // The cause is a plain Error; its message is the readback evidence copied into the diagnostic.
    expect(String((unconfirmed.cause as Error).message)).toMatch(/readback mismatch/i);
    // The unknown write is never treated as the observed state.
    expect(caught(() => store.save(draft()))).toMatchObject({ code: 'conflict' });
  });
  it('confirms an identical saved draft on retry after its immediate readback failed', () => {
    const values = new Map<string, string>();
    let failReadback = false;
    const storage = {
      getItem: (key: string) => {
        if (failReadback) { failReadback = false; throw new DOMException('Read failed', 'SecurityError'); }
        return values.get(key) ?? null;
      },
      setItem: (key: string, value: string) => { values.set(key, value); failReadback = true; },
      removeItem: (key: string) => { values.delete(key); },
    } as unknown as Storage;
    const store = createOpeningDraftStore(storage, target); store.load();
    const next = draft();
    expect(caught(() => store.save(next))).toMatchObject({ code: 'unconfirmed' });
    store.save(next);
    expect(store.hasExternalChange()).toBe(false);
    expect(store.load()).toEqual(next);
  });
  it.each([['QuotaExceededError', 'quota'], ['NS_ERROR_DOM_QUOTA_REACHED', 'quota'], ['InvalidStateError', 'unavailable']] as const)('classifies a recovery write refused with %s as %s', async (name, code) => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const store = createOpeningRecoveryStore(window, 'chat');
    await store.load();
    vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementationOnce(() => { throw new DOMException('Refused', name); });
    await expect(store.clear()).rejects.toMatchObject({ code });
  });
  it('tells an unreadable recovery store from a damaged record and a newer one', async () => {
    vi.stubGlobal('indexedDB', new IDBFactory());
    const store = createOpeningRecoveryStore(window, 'chat');
    await store.load();
    const put = async (value: unknown) => {
      const request = indexedDB.open('daoyuan-opening', 1);
      await new Promise<void>((resolve, reject) => {
        request.onerror = () => { reject(request.error!); };
        request.onsuccess = () => {
          const transaction = request.result.transaction('recovery', 'readwrite');
          transaction.objectStore('recovery').put(value, 'chat');
          transaction.oncomplete = () => { request.result.close(); resolve(); };
        };
      });
    };
    for (const [stored, code] of [
      ['{damaged', 'corrupt'], [{ not: 'text' }, 'corrupt'], ['{"schemaVersion":2,"data":{}}', 'corrupt'], ['{"schemaVersion":99,"data":{}}', 'future'],
    ] as const) {
      await put(stored);
      await expect(store.load()).rejects.toMatchObject({ code });
      expect(store.raw()).toBe(typeof stored === 'string' ? stored : null);
    }
    vi.spyOn(indexedDB, 'open').mockImplementation(() => { throw new DOMException('Denied', 'SecurityError'); });
    await expect(store.load()).rejects.toMatchObject({ code: 'unavailable' });
  });
  it('keeps quota failures distinct from unavailable storage', () => {
    const full = new DOMException('Full', 'QuotaExceededError');
    const storage = { getItem: () => null, setItem: () => { throw full; }, removeItem: () => undefined } as unknown as Storage;
    const store = createOpeningDraftStore(storage, target);
    expect(caught(() => store.save(draft()))).toMatchObject({ code: 'quota', cause: full });
  });
  it('distinguishes a newer preset file from an unrecognized one', () => {
    expect(() => decodeOpeningPresetImport('{"schemaVersion":2,"data":{}}'))
      .toThrow(presetFailure('This preset file is from a newer version. Update the creator to import it.'));
    expect(() => decodeOpeningPresetImport('{"schemaVersion":"1","data":{}}')).toThrow(presetFailure('Unrecognized preset file version.'));
  });
});
