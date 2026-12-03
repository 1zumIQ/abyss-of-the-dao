import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp, h } from 'vue';
import { createOpeningDraft, type OpeningDraft } from '@daoyuan/domain/opening/draft';
import type { OpeningDirectoryV1 } from '@daoyuan/domain/opening/directory';
import type { OpeningPresetData } from '@daoyuan/domain/opening/contracts';
import type { CharacterCreatorHost } from '../host/character-creator-host';
import { openingChatDraftCodec, type OpeningChatDraft } from '../persistence/contracts';
import openingFixture from '../persistence/fixtures/chat-draft-v3-pending-5.3.0.json';
import { OpeningStorageError } from '../persistence/chat-draft';
import { CreatorError, type CreatorMessage } from '../i18n';
import { OpeningRuleError } from '@daoyuan/domain/opening/issues';
import { useCharacterCreator, type CharacterCreatorOptions } from './use-character-creator';

const mounted: (() => void)[] = [];
afterEach(() => { mounted.splice(0).forEach((dispose) => dispose()); vi.useRealTimers(); });
function setup(initialDraft: OpeningChatDraft | null = null, initialError: CreatorMessage | null = null) {
  let listener: Parameters<CharacterCreatorHost['subscribe']>[0] | undefined;
  const host: CharacterCreatorHost = {
    target: { avatar: 'lin.png', chatId: 'chat-a', characterName: '道渊', coreVersion: '5.3.0', messageId: 0, swipeId: 0 },
    initialDraft, initialError, initialSaveError: null,
    saveDraft: vi.fn(), start: vi.fn(async () => undefined), resume: vi.fn(async () => undefined), retryWithNewWorldbook: vi.fn(async () => undefined),
    cancel: vi.fn(() => false), pending: () => initialDraft?.pending ?? null, inspectRecoveryAction: async () => 'continue', rawDraft: () => null, rawLegacyPresets: () => null, resetDraft: vi.fn(),
    reloadDraft: vi.fn(async () => initialDraft), maintainCompletedOpening: async () => {}, isCurrent: () => true, legacyPresets: () => ({ presets: [], warning: null }),
    subscribe: (next) => { listener = next; return () => { listener = undefined; }; }, dispose: vi.fn(),
  };
  const directory: OpeningDirectoryV1 = { schemaVersion: 1, data: { sources: [], presets: [], atoms: {} } };
  const options: CharacterCreatorOptions = {
    host, workshopOrigin: 'https://example.test',
    directoryClient: {
      getSnapshot: () => ({ status: 'ready', directory, error: null }), subscribe: () => () => undefined,
      mountAccess: () => () => undefined, load: async () => directory, refresh: async () => directory, dispose: () => undefined,
    },
  };
  let state!: ReturnType<typeof useCharacterCreator>;
  const element = document.createElement('div'); document.body.append(element);
  const app = createApp({ setup() { state = useCharacterCreator(options); return () => h('div'); } });
  app.mount(element); mounted.push(() => { app.unmount(); element.remove(); });
  return { host, state, notify: (event: Parameters<NonNullable<typeof listener>>[0]) => listener?.(event) };
}
function preset(values: OpeningPresetData['values'], scope: 'complete' | 'partial' = 'partial'): OpeningPresetData {
  const identity = { entryId: 'entry_00000000-0000-7000-8000-000000000000', displayName: '青丘来客' };
  if (scope === 'complete') return { ...identity, scope, values: { ...values, mode: 'simple', protagonist: { ...values.protagonist, name: '新主角' } } };
  return { ...identity, scope, values };
}

describe('character creator draft actions', () => {
  it('keeps the draft saved when navigating an unfinished opening', () => {
    vi.useFakeTimers();
    const { state, host } = setup(openingChatDraftCodec.decode(openingFixture).data);
    state.step.value = 1;
    vi.advanceTimersByTime(500);
    expect(state.saved.value).toBe(true);
    expect(host.saveDraft).not.toHaveBeenCalled();
  });
  it('debounces typing and reports saved only after the host accepts the current draft', () => {
    vi.useFakeTimers();
    const { state, host } = setup();
    state.edit((draft) => { draft.protagonist.name = '林青'; });
    state.edit((draft) => { draft.protagonist.race = '狐族'; });
    expect(state.saving.value).toBe(true);
    expect(state.saved.value).toBe(false);
    vi.advanceTimersByTime(399); expect(host.saveDraft).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(host.saveDraft).toHaveBeenCalledWith(expect.objectContaining({ protagonist: expect.objectContaining({ name: '林青', race: '狐族' }) }), 0);
    expect(state.saved.value).toBe(true);
    expect(state.saving.value).toBe(false);
    vi.mocked(host.saveDraft).mockImplementationOnce(() => { throw new OpeningStorageError('quota', 'Browser storage is full. Export the draft before retrying.'); });
    state.edit((draft) => { draft.protagonist.name = '林玄'; });
    vi.advanceTimersByTime(400); expect(state.saved.value).toBe(false); expect(state.saveError.value?.key).toBe('Browser storage is full. Export the draft before retrying.');
  });

  it('keeps the entire proposal untouched until all name conflicts are resolved', () => {
    const { state } = setup();
    state.edit((draft) => { draft.protagonist.fortunes = [{ name: '剑骨', description: '当前效果' }]; draft.protagonist.name = '林青'; });
    state.applyPreset(preset({ protagonist: { race: '狐族', fortunes: [{ name: '剑骨', description: '新效果' }] } }));
    expect(state.draft.value.protagonist.race).toBe('人族');
    expect(state.conflict.value?.result.conflicts).toHaveLength(1);
    state.conflict.value = null;
    expect(state.draft.value.protagonist.fortunes[0]?.description).toBe('当前效果');
    state.applyPreset(preset({ protagonist: { race: '狐族', fortunes: [{ name: '剑骨', description: '新效果' }] } }));
    const id = state.conflict.value!.result.conflicts[0]!.id;
    state.resolveConflicts({ [id]: 'replace' });
    expect(state.draft.value.protagonist.race).toBe('狐族');
    expect(state.draft.value.protagonist.fortunes[0]?.description).toBe('新效果');
    state.undo(); expect(state.draft.value.protagonist.race).toBe('人族');
  });

  it('replaces complete configurations and restores all prior values with one undo', () => {
    const initial = createOpeningDraft(); initial.protagonist.name = '旧主角'; initial.companions = [{ name: '故人' }];
    const { state } = setup({ values: initial, step: 2, pending: null });
    state.applyPreset(preset({ protagonist: { name: '新主角' } }, 'complete'));
    expect(state.draft.value.companions).toEqual([]);
    expect(state.draft.value.protagonist.name).toBe('新主角');
    state.undo(); expect(state.draft.value).toEqual(initial);
  });

  it('opens a draft saved on the former overview step at the last editing step', () => {
    // Drafts written before the overview became a panel persist step 4.
    const { state } = setup({ values: createOpeningDraft(), step: 4, pending: null });
    expect(state.step.value).toBe(3);
  });

  it('keeps the last twenty explicit changes available to undo', () => {
    const { state } = setup();
    for (let index = 1; index <= 25; index += 1) {
      state.applyPreset(preset({ protagonist: { name: String(index) } }));
    }
    expect(state.draft.value.protagonist.name).toBe('25');
    for (let index = 0; index < 20; index += 1) state.undo();
    expect(state.draft.value.protagonist.name).toBe('5');
    state.undo();
    expect(state.draft.value.protagonist.name).toBe('5');
  });

  it('preserves unsaved edits on external storage change and only reloads on explicit action', async () => {
    vi.useFakeTimers();
    const original = createOpeningDraft(); original.protagonist.name = '已保存的人物';
    const { state, host, notify } = setup({ values: original, step: 1, pending: null });
    state.edit((draft) => { draft.protagonist.name = '本页编辑'; });
    notify({ type: 'storage-conflict', message: { key: 'Another window changed this draft. Your edits are preserved. Reload to continue.' } });
    vi.advanceTimersByTime(500); expect(host.saveDraft).not.toHaveBeenCalled();
    expect(state.draft.value.protagonist.name).toBe('本页编辑');
    await state.reload(); expect(state.draft.value.protagonist.name).toBe('已保存的人物');
    expect(state.externalChange.value).toBe(false);
  });

  it('does not overwrite unreadable persisted bytes and prevents an invalid start', async () => {
    vi.useFakeTimers();
    const { state, host } = setup(null, { key: 'This draft is from a newer version. Update the creator. Its original content is preserved.' });
    state.edit((draft) => { draft.protagonist.name = '可导出的编辑'; });
    vi.advanceTimersByTime(500); await state.run('start');
    expect(host.saveDraft).not.toHaveBeenCalled(); expect(host.start).not.toHaveBeenCalled();
    const clean = setup(); await clean.state.run('start'); expect(clean.host.start).not.toHaveBeenCalled();
    expect(clean.state.issues.value.some((issue) => issue.field === 'protagonist.name')).toBe(true);
  });

  it('freezes editing while the real host start is pending and submits only once', async () => {
    const { state, host } = setup();
    state.edit((draft) => { draft.protagonist.name = '林青'; draft.opening = { kind: 'fixed', text: '山门在望。' }; });
    let complete!: () => void;
    vi.mocked(host.start).mockImplementation(() => new Promise<void>((resolve) => { complete = resolve; }));
    const running = state.run('start');
    expect(state.canEdit.value).toBe(false);
    state.edit((draft: OpeningDraft) => { draft.protagonist.name = '不应改变'; });
    state.reset();
    expect(host.resetDraft).not.toHaveBeenCalled();
    await state.run('start'); expect(host.start).toHaveBeenCalledTimes(1);
    expect(state.draft.value.protagonist.name).toBe('林青');
    complete(); await running;
  });
  it('does not schedule a draft save when navigating during the first Start', async () => {
    vi.useFakeTimers();
    const { state, host } = setup();
    state.edit((draft) => { draft.protagonist.name = 'Lin'; });
    let finish!: () => void;
    vi.mocked(host.start).mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const running = state.run('start');
    vi.mocked(host.saveDraft).mockClear();
    state.step.value = 1;
    expect(state.saving.value).toBe(false);
    vi.advanceTimersByTime(500);
    expect(host.saveDraft).not.toHaveBeenCalled();
    finish(); await running;
  });
});

describe('character creator failure outcomes', () => {
  function ready(state: ReturnType<typeof setup>['state']) {
    state.edit((draft) => { draft.protagonist.name = '林青'; draft.opening = { kind: 'fixed', text: '山门在望。' }; });
  }
  it('shows an autosave warning and still submits the current opening', async () => {
    const { state, host } = setup();
    ready(state);
    vi.mocked(host.saveDraft).mockImplementationOnce(() => {
      throw new OpeningStorageError('quota', 'Browser storage is full. Export the draft before retrying.');
    });
    await state.run('start');
    expect(state.saveError.value).toMatchObject({ operation: 'save-draft', reason: 'storage.quota' });
    expect(host.start).toHaveBeenCalledWith(expect.objectContaining({ protagonist: expect.objectContaining({ name: '林青' }) }), state.step.value);
    expect(state.status.value).toMatchObject({ key: 'Opening completed. You can continue the story.' });
  });
  it('keeps a stable reason, the original cause and the unchanged chat outcome for a start that wrote nothing', async () => {
    const { state, host } = setup();
    ready(state);
    const lost = new TypeError('Failed to fetch');
    vi.mocked(host.start).mockRejectedValueOnce(lost);
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await state.run('start');
    expect(state.status.value).toMatchObject({ key: 'The operation did not complete. Retry.', operation: 'start-opening', reason: 'unexpected', outcome: 'chat-unchanged' });
    expect(state.status.value && 'diagnostic' in state.status.value && state.status.value.diagnostic).toMatch(/subject\.coreVersion: 5\.3\.0[\s\S]*error: TypeError: Failed to fetch/);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('start-opening'), lost);
    log.mockRestore();
  });
  it('reports unknown completion when a recovery record exists after the failure', async () => {
    const { state, host } = setup();
    ready(state);
    const pending = { attemptId: 'attempt-1' } as unknown as ReturnType<CharacterCreatorHost['pending']>;
    vi.mocked(host.start).mockImplementationOnce(async () => {
      host.pending = () => pending;
      throw new CreatorError('The operation stopped or confirmation timed out. Check the saved result first.');
    });
    await state.run('start');
    expect(state.status.value).toMatchObject({ reason: 'creator', outcome: 'opening-pending' });
    expect(state.pending.value).toBe(pending);
  });
  it('separates unconfirmed draft writes from rejected ones and keeps their storage cause', () => {
    vi.useFakeTimers();
    const { state, host } = setup();
    const readback = new Error('Draft readback mismatch');
    vi.mocked(host.saveDraft).mockImplementationOnce(() => {
      throw new OpeningStorageError('unconfirmed', 'The browser did not confirm that the draft was saved. Export a backup before retrying.', { cause: readback });
    });
    state.edit((draft) => { draft.protagonist.name = '林青'; });
    vi.advanceTimersByTime(400);
    expect(state.saved.value).toBe(false);
    expect(state.saveError.value).toMatchObject({ operation: 'save-draft', reason: 'storage.unconfirmed', outcome: 'draft-unconfirmed' });
    expect(state.saveError.value && 'diagnostic' in state.saveError.value && state.saveError.value.diagnostic).toContain('cause.1: Error: Draft readback mismatch');
  });
  it('keeps expected rule rejections local and leaves the draft unchanged', () => {
    const { state } = setup();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    state.reportError(new OpeningRuleError('openingTextCodeFence'));
    expect(state.status.value).toMatchObject({ reason: 'rule.openingTextCodeFence', outcome: 'draft-unchanged' });
    expect(log).not.toHaveBeenCalled();
    log.mockRestore();
  });
});
