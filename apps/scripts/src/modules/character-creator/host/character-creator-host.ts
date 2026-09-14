import { v4 as uuidv4 } from 'uuid';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { openingDraftSchema, validateOpeningFirstText, validateOpeningStart, type OpeningDraft } from '@daoyuan/catalog/opening/rules';
import { z } from 'zod';
import { validateOpeningRandomState } from '@daoyuan/catalog-data/opening';
import {
  OPENING_OWNERSHIP_KEY, jsonObjectSchema, openingCompletionCodec, openingMessageSchema, openingOwnershipCodec, openingWorldbookReceiptCodec,
  openingPendingSchema, type OpeningChatDraft, type OpeningPending, type OpeningTarget,
} from '../persistence/contracts';
import { createOpeningDraftStore, type OpeningDraftStore } from '../persistence/chat-draft';
import { readLegacyOpeningPresets } from '../persistence/legacy-presets';
import { prepareOpeningMvu } from './mvu-update';
import { createOpeningStatData, isUnstartedMvu } from './initial-state';
import { createOpeningSettingEntries } from './opening-setting';
import { convertLegacyOpeningSetting, convertLegacyOpeningWorldbook } from './legacy-worldbook';
import {
  canSaveOpeningRenderState, createTavernOpeningAdapter, messageValues, worldbookSchema,
  type OpeningCapture, type OpeningMessage, type OpeningWorldbook, type TavernOpeningAdapter,
} from './tavern-adapter';

type HostEvent = { type: 'target-changed' | 'storage-conflict' | 'progress'; message: string };
const locksKey = Symbol.for('daoyuan.opening.inflight.v1');
const jsonEqual = (a: unknown, b: unknown) => canonicalizeJson(a) === canonicalizeJson(b);
function sameOpeningBaseline(a: OpeningCapture, b: OpeningCapture): boolean {
  // Generation updates live host metadata (for example timedWorldInfo). We only
  // own the initial message; its identity and contents must remain unchanged.
  return jsonEqual(a.target, b.target) && jsonEqual(a.message, b.message);
}

function requireInitial(capture: Pick<OpeningCapture, 'target' | 'message'>, legacy = false): void {
  const message = capture.message;
  if (message.mes !== '[重塑仙缘]' || message.swipes?.[capture.target.swipeId] !== undefined
    && message.swipes[capture.target.swipeId] !== '[重塑仙缘]'
    || message.extra?.[OPENING_OWNERSHIP_KEY] !== undefined || legacy && !isUnstartedMvu(messageValues(message))) {
    throw new Error('无法证明此聊天尚未开局，请保留当前存档并新建聊天。');
  }
}

function createCommittedMessage(pending: OpeningPending): OpeningMessage {
  const message = openingMessageSchema.parse(pending.baseline.message);
  const swipeId = pending.target.swipeId;
  const completion = openingCompletionCodec.encode({ attemptId: pending.attemptId, worldbookName: pending.worldbookName });
  const data = jsonObjectSchema.parse({ ...messageValues(message), stat_data: pending.mvu?.statData ?? createOpeningStatData(pending.values) });
  message.mes = pending.firstText;
  if (message.swipes) message.swipes[swipeId] = pending.firstText;
  message.variables ??= Array.from({ length: message.swipes?.length ?? swipeId + 1 }, () => ({}));
  if (Array.isArray(message.variables)) {
    while (message.variables.length <= swipeId) message.variables.push({});
    message.variables[swipeId] = data;
  } else message.variables[String(swipeId)] = data;
  message.extra = { ...message.extra, [OPENING_OWNERSHIP_KEY]: completion };
  if (message.swipe_info !== undefined) {
    const info = z.array(jsonObjectSchema).parse(message.swipe_info);
    const active = jsonObjectSchema.parse(info[swipeId]);
    info[swipeId] = { ...active, extra: { ...jsonObjectSchema.parse(active.extra ?? {}), [OPENING_OWNERSHIP_KEY]: completion } };
    message.swipe_info = info;
  }
  return openingMessageSchema.parse(message);
}
function isCommittedMessage(message: OpeningMessage, expected: OpeningMessage): boolean {
  return jsonEqual(message, expected);
}

type PendingCommit = { pending: OpeningPending; message: OpeningMessage };
type OperationGuard =
  | { kind: 'preparing'; baseline: OpeningCapture }
  | { kind: 'committing'; write: PendingCommit };

function hasOwnCompletion(message: OpeningMessage, pending: OpeningPending): boolean {
  const decoded = openingCompletionCodec.safeDecode(message.extra?.[OPENING_OWNERSHIP_KEY]);
  return decoded.success && decoded.data.data.attemptId === pending.attemptId
    && decoded.data.data.worldbookName === pending.worldbookName;
}

function hasOwnWorldbook(book: OpeningWorldbook, pending: OpeningPending): boolean {
  return [book, ...Object.values(book.entries)].some((value, index) => {
    const extra = jsonObjectSchema.safeParse(value.extra);
    const receipt = (index === 0 ? openingWorldbookReceiptCodec : openingOwnershipCodec).safeDecode(extra.success ? extra.data[OPENING_OWNERSHIP_KEY] : undefined);
    return receipt.success && receipt.data.data.attemptId === pending.attemptId
      && receipt.data.data.avatar === pending.target.avatar && receipt.data.data.chatId === pending.target.chatId;
  });
}

function createOwnedWorldbook(pending: OpeningPending): OpeningWorldbook {
  const entries: OpeningWorldbook['entries'] = {};
  const settings = pending.settingEntries.flatMap((entry) => convertLegacyOpeningSetting(entry.content) ?? [entry]);
  for (const [uid, setting] of settings.entries()) {
    entries[String(uid)] = {
      uid, displayIndex: Object.keys(entries).length, ...setting,
      disable: false, constant: true, vectorized: false, selective: false,
      key: [], keysecondary: [], selectiveLogic: 0, scanDepth: null,
      position: 0, role: 0, depth: 4, order: 100,
      useProbability: true, probability: 100, excludeRecursion: true, preventRecursion: true,
      delayUntilRecursion: false, sticky: null, cooldown: null, delay: null,
    };
  }
  return worldbookSchema.parse({ entries,
    extra: { [OPENING_OWNERSHIP_KEY]: openingWorldbookReceiptCodec.encode({
      attemptId: pending.attemptId, avatar: pending.target.avatar, chatId: pending.target.chatId,
    }) },
  });
}

/** Real entrypoint; the session also accepts a boundary adapter for contract tests. */
export async function createCharacterCreatorHost(frameWindow: Window) {
  const adapter = await createTavernOpeningAdapter(frameWindow);
  const host = createCharacterCreatorSession(adapter, frameWindow);
  await host.maintainCompletedOpening();
  return host;
}

export function createCharacterCreatorSession(adapter: TavernOpeningAdapter, frameWindow: Window) {
  const listeners = new Set<(event: HostEvent) => void>();
  const lifetime = new AbortController();
  const activeControllers = new Set<AbortController>();
  let storageConflict = false;
  let store: OpeningDraftStore | null = null;
  let target: OpeningTarget | null = null;
  let initialError: string | null = null;
  let initialDraft: OpeningChatDraft | null = null;
  let currentDraft: OpeningChatDraft | null = null;
  let operationGuard: OperationGuard | null = null;
  const emit = (event: HostEvent) => { for (const listener of listeners) listener(event); };
  try {
    target = adapter.identifyTarget();
    store = createOpeningDraftStore(adapter.sourceWindow.localStorage, target);
    initialDraft = store.load(); currentDraft = initialDraft;
  } catch (error) {
    initialError = error instanceof Error && error.name !== 'ZodError' ? error.message : '无法读取当前聊天消息，请保存聊天并刷新后重试。';
  }
  const assertCurrent = () => {
    if (storageConflict) throw new Error('另一窗口修改了草稿，请重新载入后继续。');
    if (lifetime.signal.aborted || !target || !jsonEqual(adapter.identifyTarget(), target)) throw new Error('当前聊天已切换或被修改，本次开局已停止。');
  };
  const abort = () => {
    lifetime.abort();
    emit({ type: 'target-changed', message: '当前聊天已切换，请在新聊天重新打开创建器。' });
  };
  const unsubscribe = adapter.subscribe(() => {
    try {
      if (target && jsonEqual(adapter.identifyTarget(), target)) return;
    } catch { /* An unreadable new target also invalidates this session. */ }
    abort();
  });
  const onStorage = (event: StorageEvent) => {
    if (event.key === store?.key && store.hasExternalChange()) {
      storageConflict = true;
      for (const controller of activeControllers) controller.abort();
      emit({ type: 'storage-conflict', message: '另一窗口修改了此草稿。当前编辑已保留，请重新载入后继续。' });
    }
  };
  adapter.sourceWindow.addEventListener('storage', onStorage);
  const onPageHide = () => lifetime.abort();
  frameWindow.addEventListener('pagehide', onPageHide, { once: true });

  const bounded = async <T>(operation: (signal: AbortSignal) => Promise<T>, ms = 20000): Promise<T> => {
    const check = () => {
      assertCurrent();
      if (operationGuard?.kind === 'committing') {
        requireBaseline(operationGuard.write, adapter.capture());
      } else if (operationGuard?.kind === 'preparing'
        && !sameOpeningBaseline(adapter.capture(), operationGuard.baseline)) {
        throw new Error('准备开局时聊天发生了变化，本次开局已停止。请检查当前聊天后重试。');
      }
    };
    check();
    const controller = new AbortController();
    activeControllers.add(controller);
    const stop = () => controller.abort();
    lifetime.signal.addEventListener('abort', stop, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const failed = new Promise<never>((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(new Error('操作已停止或确认超时，请先检查保存结果。')), { once: true });
      timer = setTimeout(stop, ms);
    });
    try {
      const value = await Promise.race([operation(controller.signal), failed]);
      check(); return value;
    } finally {
      clearTimeout(timer); lifetime.signal.removeEventListener('abort', stop);
      activeControllers.delete(controller);
    }
  };
  const save = (draft: OpeningChatDraft) => {
    assertCurrent();
    if (!store || initialError) throw new Error(initialError ?? '无可靠聊天身份，无法保存。');
    store.save(draft); currentDraft = draft;
  };
  const locks = (): Map<string, Promise<void>> => {
    const owner = adapter.sourceWindow as Window & { [locksKey]?: Map<string, Promise<void>> };
    return owner[locksKey] ?? (owner[locksKey] = new Map<string, Promise<void>>());
  };
  const single = (operation: () => Promise<void>): Promise<void> => {
    if (!store) return Promise.reject(new Error(initialError ?? '无可靠聊天身份，无法开始。'));
    const map = locks(); const old = map.get(store.key);
    if (old) return old;
    const key = store.key;
    const pending = operation().finally(() => {
      operationGuard = null;
      if (map.get(key) === pending) map.delete(key);
    });
    map.set(key, pending); return pending;
  };
  const requireBaseline = ({ pending, message }: PendingCommit, capture: OpeningCapture) => {
    if (capture.messageCount !== 1 || !jsonEqual(capture.target, pending.target)
      || !jsonEqual(capture.message, pending.baseline.message) && !isCommittedMessage(capture.message, message)) {
      throw new Error('目标聊天消息已被外部修改，请保留当前记录并检查。');
    }
  };
  // Best-effort migration is limited to the exact book referenced by this chat.
  // Deleted, unfamiliar or unavailable books must not block opening/recovery.
  const maintainBook = async (name: string, existing?: OpeningWorldbook) => {
    try { await bounded(() => adapter.unbindOpeningWorldbook(name)); }
    catch { console.warn('开局说明书解绑未完成，下次恢复时重试。'); }
    try {
      const actual = existing ?? await bounded((signal) => adapter.readWorldbook(name, signal));
      if (!actual) return;
      const result = convertLegacyOpeningWorldbook(actual);
      if (!result.converted) return;
      await bounded(() => adapter.writeWorldbook(name, result.worldbook));
      const saved = await bounded((signal) => adapter.readWorldbook(name, signal));
      if (!jsonEqual(saved, result.worldbook)) console.warn('旧开局说明书转换保存待确认。');
    } catch { /* Keep the old book usable; conversion is not a submission gate. */ }
  };
  const finish = async (pending: OpeningPending, reload = true) => {
    save({ values: pending.values, step: currentDraft?.step ?? 4, pending: null });
    try { adapter.notifySkippedMvu(pending.mvu?.skipped ?? []); }
    catch { console.warn('开局已保存；以下字段未写入 MVU：', pending.mvu?.skipped ?? []); }
    emit({ type: 'progress', message: reload ? '开局已保存，正在刷新聊天。' : '开局已保存，恢复记录已清理。' });
    operationGuard = null;
    if (!reload) return;
    try { await bounded(() => adapter.reload()); }
    catch {
      if (!lifetime.signal.aborted) emit({ type: 'progress', message: '开局已保存，请刷新聊天查看首轮。' });
    }
  };
  const commit = async (pending: OpeningPending) => {
    assertCurrent();
    operationGuard = null;
    if (!jsonEqual(pending.target, target)) throw new Error('待提交记录不属于当前聊天，请保留原文检查。');
    let server = await bounded((signal) => adapter.readChat(pending.target, signal));
    // The marker was saved together with this attempt's first turn and MVU.
    // Once present in the persisted target, never initialize it again: native
    // MVU may already have added its status bar or changed that message's state.
    if (hasOwnCompletion(server.message, pending)) {
      await maintainBook(pending.worldbookName);
      await finish(pending, false); return;
    }
    const write = { pending, message: createCommittedMessage(pending) };
    operationGuard = { kind: 'committing', write };
    requireBaseline(write, server);
    requireInitial({ target: pending.target, message: pending.baseline.message }, pending.mvu === null);
    const issues = [...validateOpeningStart(pending.values), ...validateOpeningRandomState(pending.target.coreVersion, pending.values), ...validateOpeningFirstText(pending.firstText, pending.values.opening.kind)];
    if (issues.length) throw new Error('待提交开局内容无法验证，请保留原文并更新创建器。');
    assertCurrent();
    let actual = await bounded((signal) => adapter.readWorldbook(pending.worldbookName, signal));
    requireBaseline(write, server); requireBaseline(write, adapter.capture());
    emit({ type: 'progress', message: '正在保存开局说明世界书。' });
    if (!actual) {
      const desired = createOwnedWorldbook(pending);
      await bounded(() => adapter.createEmptyWorldbook(pending.worldbookName));
      // Creation and content persistence are two distinct writes. An interruption
      // here leaves an unowned object; retries must select a new attempt/name.
      requireBaseline(write, adapter.capture());
      await bounded(() => adapter.writeWorldbook(pending.worldbookName, desired));
      actual = await bounded((signal) => adapter.readWorldbook(pending.worldbookName, signal));
    }
    if (!actual || !hasOwnWorldbook(actual, pending)
      && server.worldbookName !== pending.worldbookName && adapter.capture().worldbookName !== pending.worldbookName) {
      throw new Error('目标世界书尚未确认写入，请换世界书重试。');
    }
    await maintainBook(pending.worldbookName, actual);
    requireBaseline(write, adapter.capture());
    // The book is reference material; never bind or activate it automatically.
    // Recheck the server after book I/O before replacing the initial message.
    server = await bounded((signal) => adapter.readChat(pending.target, signal));
    requireBaseline(write, server);
    requireBaseline(write, adapter.capture());
    emit({ type: 'progress', message: '正在保存首轮并检查服务端结果。' });
    try {
      await bounded(() => adapter.setMessage(pending.target, write.message));
      await bounded(() => adapter.saveChat());
    } catch {
      assertCurrent(); // Unknown save result is resolved below, never assumed failed.
    }
    server = await bounded((signal) => adapter.readChat(pending.target, signal));
    if (!isCommittedMessage(server.message, write.message)) {
      requireBaseline(write, server);
      throw new Error('保存结果待确认。开局设定已保留，请继续提交同一份首轮。');
    }
    await finish(pending);
  };

  return {
    target, initialDraft, initialError,
    maintainCompletedOpening: async (): Promise<void> => {
      if (!target || initialError || currentDraft?.pending) return;
      const completion = adapter.completedOpening();
      if (!completion || completion.worldbookName !== `道渊开局 · ${completion.attemptId}`) return;
      await single(() => maintainBook(completion.worldbookName));
    },
    saveDraft(values: OpeningDraft, step: number): void {
      if (currentDraft?.pending) throw new Error('已有待提交开局，请先完成同一份首轮。');
      save({ values: openingDraftSchema.parse(values), step, pending: null });
    },
    start(values: OpeningDraft, step: number): Promise<void> {
      return single(async () => {
        if (currentDraft?.pending) return commit(currentDraft.pending);
        const frozen = openingDraftSchema.parse(values);
        const issues = [...validateOpeningStart(frozen), ...validateOpeningRandomState(target?.coreVersion ?? '', frozen)];
        if (issues.length) throw new Error(issues.map((issue) => issue.reason).join('；'));
        save({ values: frozen, step, pending: null });
        const baseline = adapter.capture(); requireInitial(baseline);
        operationGuard = { kind: 'preparing', baseline };
        let server = await bounded((signal) => adapter.readChat(baseline.target, signal));
        if (!jsonEqual(server, baseline) && canSaveOpeningRenderState(server, baseline)) {
          emit({ type: 'progress', message: '正在同步初始楼层并核对服务端记录。' });
          try { await bounded(() => adapter.saveChat()); }
          catch { assertCurrent(); } // A lost save response is resolved by readback.
          server = await bounded((signal) => adapter.readChat(baseline.target, signal));
        }
        if (!jsonEqual(server, baseline)) throw new Error('初始楼层与服务端记录不一致，开局已停止。请检查聊天后重试。');
        const mvu = await bounded(() => prepareOpeningMvu(messageValues(baseline.message), frozen, adapter.validateMvu));
        const attemptId = uuidv4();
        const settingEntries = createOpeningSettingEntries(frozen);
        const settingText = settingEntries.map((entry) => entry.content).join('\n\n');
        emit({ type: 'progress', message: frozen.opening.kind === 'generated' ? '正在准备首轮剧情。' : '正在准备开局。' });
        let firstText: string;
        if (frozen.opening.kind === 'fixed') firstText = frozen.opening.text;
        else {
          try {
            firstText = await bounded(() => adapter.generate(attemptId,
              `根据当前预设和世界书规则，结合人物设定与以下情景撰写开局首轮。\n${frozen.opening.kind === 'generated' ? frozen.opening.scene : ''}`,
              settingText), 180000);
          } catch (error) {
            try { adapter.stopGeneration(attemptId); } catch { /* Generation may already have stopped. */ }
            throw error;
          }
        }
        const textIssues = validateOpeningFirstText(firstText, frozen.opening.kind);
        if (textIssues.length) throw new Error(textIssues.join('；'));
        const pending = openingPendingSchema.parse({ attemptId, target: baseline.target,
          baseline: { message: baseline.message, worldbookName: baseline.worldbookName },
          values: frozen, firstText, settingEntries, mvu, worldbookName: `道渊开局 · ${attemptId}` });
        // Generation and injection cleanup may have caused host events/saves.
        if (!sameOpeningBaseline(adapter.capture(), baseline)) throw new Error('准备开局时聊天发生了变化，本次开局已停止。请检查当前聊天后重试。');
        save({ values: frozen, step, pending });
        await commit(pending);
      });
    },
    resume: (): Promise<void> => single(async () => {
      if (!currentDraft?.pending) throw new Error('当前聊天没有待提交开局。');
      await commit(currentDraft.pending);
    }),
    retryWithNewWorldbook: (): Promise<void> => single(async () => {
      const old = currentDraft?.pending;
      if (!old) throw new Error('当前聊天没有待提交开局。');
      const server = await bounded((signal) => adapter.readChat(old.target, signal));
      if (server.messageCount !== 1 || !jsonEqual(server.message, old.baseline.message)
        || !jsonEqual(adapter.capture().message, old.baseline.message)) {
        throw new Error('原聊天消息已改变，请继续检查同一开局，不能更换目标书。');
      }
      const existing = await bounded((signal) => adapter.readWorldbook(old.worldbookName, signal));
      if (existing && hasOwnWorldbook(existing, old)) {
        throw new Error('目标世界书已有开局记录，请选择“继续开局”，保留同一份开场内容。');
      }
      const attemptId = uuidv4();
      const next = openingPendingSchema.parse({ ...old, attemptId, worldbookName: `道渊开局 · ${attemptId}` });
      save({ values: next.values, step: currentDraft?.step ?? 4, pending: next });
      await commit(next);
    }),
    pending: () => currentDraft?.pending ? structuredClone(currentDraft.pending) : null,
    rawDraft: () => store?.raw() ?? null,
    resetDraft: () => {
      assertCurrent();
      if (currentDraft?.pending) throw new Error('已有待提交开局，请继续提交并保留恢复记录。');
      store?.reset(); initialError = null; currentDraft = null;
    },
    reloadDraft: () => { currentDraft = store?.load() ?? null; initialError = null; storageConflict = false; return currentDraft; },
    legacyPresets: () => readLegacyOpeningPresets(adapter.sourceWindow.localStorage),
    rawLegacyPresets: () => adapter.sourceWindow.localStorage.getItem('daoyuanCharacterPresets'),
    subscribe: (listener: (event: HostEvent) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    dispose: () => {
      lifetime.abort(); unsubscribe(); listeners.clear();
      adapter.sourceWindow.removeEventListener('storage', onStorage);
      frameWindow.removeEventListener('pagehide', onPageHide);
    },
  };
}
export type CharacterCreatorHost = ReturnType<typeof createCharacterCreatorSession>;
