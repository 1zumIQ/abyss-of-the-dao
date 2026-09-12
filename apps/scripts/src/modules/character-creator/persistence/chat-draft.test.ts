import { afterEach, describe, expect, it } from 'vitest';
import { createOpeningDraft } from '@daoyuan/catalog/opening/rules';
import { getOpeningCardIdentity, validateOpeningRandomState } from '@daoyuan/catalog-data/opening';
import { createOpeningDraftStore, openingDraftKey } from './chat-draft';
import { decodeOpeningPresetImport, readLegacyOpeningPresets } from './legacy-presets';
import rawPendingV52 from './fixtures/chat-draft-v1-pending-5.2.0.json';
import rawPendingV53 from './fixtures/chat-draft-v1-pending-5.3.0.json';

const target = { avatar: 'same-name:card.png', chatId: 'chat:one' };
afterEach(() => localStorage.clear());

describe('chat-scoped drafts and read-only legacy import', () => {
  it.each([rawPendingV52, rawPendingV53])('reads frozen v1 pending for $data.pending.target.coreVersion without rewriting stored bytes', (fixture) => {
    const raw = JSON.stringify(fixture);
    localStorage.setItem(openingDraftKey(target), raw);
    const store = createOpeningDraftStore(localStorage, target);
    const restored = store.load();
    const expected = structuredClone(fixture.data);
    Reflect.deleteProperty(expected.pending.target, 'cardManifestHash');
    expect(restored).toEqual(expected);
    expect(restored?.pending).not.toBeNull();
    const pending = restored!.pending!;
    expect(getOpeningCardIdentity(pending.target.characterName)).toMatchObject({
      coreVersion: pending.target.coreVersion,
    });
    expect(validateOpeningRandomState(pending.target.coreVersion, pending.values)).toEqual([]);
    expect(localStorage.getItem(openingDraftKey(target))).toBe(raw);
    store.save(restored!);
    expect(JSON.parse(store.raw()!)).toEqual({ schemaVersion: 2, data: expected });
    expect(createOpeningDraftStore(localStorage, target).load()).toEqual(restored);
  });
  it.each([undefined, null, 42, 'sha256:invalid'])('rejects an invalid shipped v1 hash (%s) before normalization', (cardManifestHash) => {
    const fixture = structuredClone(rawPendingV53);
    Object.assign(fixture.data.pending.target, { cardManifestHash });
    const raw = JSON.stringify(fixture);
    localStorage.setItem(openingDraftKey(target), raw);
    const store = createOpeningDraftStore(localStorage, target);
    expect(() => store.load()).toThrow('无法读取');
    expect(() => store.save({ values: createOpeningDraft(), step: 0, pending: null })).toThrow();
    expect(store.raw()).toBe(raw);
  });
  it.each([1, 2])('retains pending ownership and baseline checks for v%s', (schemaVersion) => {
    const fixture = { ...structuredClone(rawPendingV53), schemaVersion };
    fixture.data.pending.worldbookName = '其它世界书';
    localStorage.setItem(openingDraftKey(target), JSON.stringify(fixture));
    expect(() => createOpeningDraftStore(localStorage, target).load()).toThrow('无法读取');
    fixture.data.pending.worldbookName = rawPendingV53.data.pending.worldbookName;
    Object.assign(fixture.data.pending.baseline, { worldbookName: null });
    localStorage.setItem(openingDraftKey(target), JSON.stringify(fixture));
    expect(() => createOpeningDraftStore(localStorage, target).load()).toThrow('无法读取');
  });
  it('reads a v1 draft without pending and writes only v2 on the next save', () => {
    const data = { values: createOpeningDraft(), step: 2, pending: null };
    const raw = JSON.stringify({ schemaVersion: 1, data });
    localStorage.setItem(openingDraftKey(target), raw);
    const store = createOpeningDraftStore(localStorage, target);
    expect(store.load()).toEqual(data);
    expect(store.raw()).toBe(raw);
    store.save(data);
    expect(JSON.parse(store.raw()!)).toEqual({ schemaVersion: 2, data });
  });
  it('rejects a future envelope even with otherwise valid pending data', () => {
    const raw = JSON.stringify({ ...rawPendingV53, schemaVersion: 3 });
    localStorage.setItem(openingDraftKey(target), raw);
    const store = createOpeningDraftStore(localStorage, target);
    expect(() => store.load()).toThrow('较新版本');
    expect(() => store.save({ values: createOpeningDraft(), step: 0, pending: null })).toThrow();
    expect(store.raw()).toBe(raw);
  });
  it('accepts v2 extension metadata without retaining it in the chat identity', () => {
    const data = structuredClone(rawPendingV53.data);
    Reflect.deleteProperty(data.pending.target, 'cardManifestHash');
    const raw = JSON.stringify({ schemaVersion: 2, extension: true, data: {
      ...data, extension: true,
      pending: { ...data.pending, target: { ...data.pending.target, extension: true } },
    } });
    localStorage.setItem(openingDraftKey(target), raw);
    const store = createOpeningDraftStore(localStorage, target);
    expect(store.load()).toEqual(data);
    expect(store.raw()).toBe(raw);
  });
  it.each(['5.1.0', '5.4.1', '6.0.0'])('preserves raw v1 pending while rejecting unsupported core %s', (coreVersion) => {
    const fixture = structuredClone(rawPendingV53);
    fixture.data.pending.target.coreVersion = coreVersion;
    const raw = JSON.stringify(fixture);
    localStorage.setItem(openingDraftKey(target), raw);
    const store = createOpeningDraftStore(localStorage, target);
    expect(() => store.load()).toThrow('无法读取');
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
    expect(() => store.load()).toThrow();
    expect(() => store.save({ values: createOpeningDraft(), step: 0, pending: null })).toThrow();
    expect(store.raw()).toBe(raw);
    store.reset(); store.save({ values: createOpeningDraft(), step: 0, pending: null });
    expect(store.load()?.step).toBe(0);
  });
  it('requires explicit reload after another tab updates the same key', () => {
    const first = createOpeningDraftStore(localStorage, target); first.load();
    const second = createOpeningDraftStore(localStorage, target); second.load();
    second.save({ values: createOpeningDraft(), step: 2, pending: null });
    expect(() => first.save({ values: createOpeningDraft(), step: 0, pending: null })).toThrow('另一窗口');
    expect(first.load()?.step).toBe(2);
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
    expect(() => decodeOpeningPresetImport('{"schemaVersion":20,"charName":"青禾"}')).toThrow('版本');
  });
});
