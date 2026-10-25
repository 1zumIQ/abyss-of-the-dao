import { v4 as uuidv4 } from 'uuid';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { OpeningRuleError } from '@daoyuan/domain/opening/messages';
import { openingDraftSchema, type OpeningDraft } from '@daoyuan/domain/opening/draft';
import { validateOpeningFirstText } from '@daoyuan/domain/opening/contracts';
import { validateOpeningStart } from '@daoyuan/rules/opening';
import { z } from 'zod';
import { validateOpeningRandomState } from '@daoyuan/card-data/opening';
import {
  OPENING_OWNERSHIP_KEY, jsonObjectSchema, openingCompletionCodec, openingMessageSchema, openingOwnershipCodec, openingWorldbookReceiptCodec,
  openingPendingSchema, type OpeningChatDraft, type OpeningPending, type OpeningTarget,
} from '../persistence/contracts';
import { createOpeningDraftStore, type OpeningDraftStore } from '../persistence/chat-draft';
import { CreatorError, type CreatorMessage } from '../i18n';
import { creatorFailureOf, type CreatorFeedback } from '../diagnostics';
import { readLegacyOpeningPresets } from '../persistence/legacy-presets';
import { prepareOpeningMvu } from './mvu-update';
import { createOpeningStatData, isUnstartedMvu } from './initial-state';
import { createOpeningSettingEntries } from './opening-setting';
import { convertLegacyOpeningSetting, convertLegacyOpeningWorldbook } from './legacy-worldbook';
import {
  createTavernOpeningAdapter, messageValues, worldbookSchema,
  type OpeningCapture, type OpeningMessage, type OpeningWorldbook, type TavernOpeningAdapter,
} from './tavern-adapter';

type HostEvent = { type: 'target-changed' | 'storage-conflict' | 'progress'; message: CreatorMessage };
const locksKey = Symbol.for('daoyuan.opening.inflight.v1');
const jsonEqual = (a: unknown, b: unknown) => canonicalizeJson(a) === canonicalizeJson(b);
const OPENING_PLACEHOLDER = '[重塑仙缘]';
const displayLabel = /^[^\r\n]*\S[^\r\n]*(?:\r?\n)+$/u;
// Third-party display scripts can persist one label line, such as a floor
// number, above the message text (#171). Accept only that non-blank line and
// its line breaks before the exact text; any other edit remains a conflict.
function matchesOpeningText(value: string | undefined, text: string): boolean {
  if (value === text) return true;
  if (!text || value === undefined || !value.endsWith(text)) return false;
  const label = value.slice(0, value.length - text.length);
  return displayLabel.test(label) && !label.includes(OPENING_PLACEHOLDER);
}

function openingConflicts(
  capture: Pick<OpeningCapture, 'target' | 'message'> & { messageCount?: number },
  target: OpeningTarget, pending?: OpeningPending,
): string[] {
  const fields: string[] = [];
  if (!jsonEqual(capture.target, target)) fields.push('/target');
  if (capture.messageCount !== undefined && capture.messageCount !== 1) fields.push('/messageCount');
  const message = capture.message;
  if ((message.swipe_id ?? 0) !== target.swipeId) fields.push('/message/swipe_id');
  if (message.is_user) fields.push('/message/is_user');
  if (message.is_system) fields.push('/message/is_system');
  if (message.extra?.type === 'narrator') fields.push('/message/extra/type');
  const ownCompletion = pending !== undefined && hasOwnCompletion(message, pending);
  const text = ownCompletion ? pending.firstText : OPENING_PLACEHOLDER;
  if (!matchesOpeningText(message.mes, text)) fields.push('/message/mes');
  const swipe = message.swipes?.[target.swipeId];
  if (swipe !== undefined && !matchesOpeningText(swipe, text)) fields.push(`/message/swipes/${target.swipeId}`);
  if (message.extra?.[OPENING_OWNERSHIP_KEY] !== undefined && !ownCompletion) fields.push(`/message/extra/${OPENING_OWNERSHIP_KEY}`);
  return fields;
}

function requireInitial(capture: Pick<OpeningCapture, 'target' | 'message'> & { messageCount?: number }, legacy = false): void {
  const fields = openingConflicts(capture, capture.target);
  if (legacy && !isUnstartedMvu(messageValues(capture.message))) fields.push('/message/variables');
  if (fields.length) {
    throw new CreatorError('Cannot confirm that this chat has not started. Preserve the current save and create a new chat.', undefined,
      `Cannot confirm that this chat has not started. Preserve the current save and create a new chat. Changed fields: ${fields.join(', ')}.`);
  }
}

function createCommittedMessage(pending: OpeningPending, server: OpeningMessage, memory: OpeningMessage): OpeningMessage {
  const message = structuredClone(server);
  const swipeId = pending.target.swipeId;
  // Rendering can advance this flag without saving. Preserve that active flag
  // while keeping the server's other swipe state.
  if (Array.isArray(memory.is_ejs_processed) && memory.is_ejs_processed[swipeId] === true) {
    const flags = Array.isArray(message.is_ejs_processed) ? [...message.is_ejs_processed] : [];
    while (flags.length <= swipeId) flags.push(null);
    flags[swipeId] = true; message.is_ejs_processed = flags;
  }
  const completion = openingCompletionCodec.encode({ attemptId: pending.attemptId, worldbookName: pending.worldbookName });
  const statData = pending.mvu?.statData ?? jsonObjectSchema.parse(createOpeningStatData(pending.values));
  const data = { ...messageValues(message), stat_data: statData };
  // Replace the whole text, including a tolerated display label: its script
  // reapplies that label, and the saved first turn stays the validated text.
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
  let initialError: CreatorFeedback | null = null;
  let initialDraft: OpeningChatDraft | null = null;
  let currentDraft: OpeningChatDraft | null = null;
  let preparingTarget: OpeningTarget | null = null;
  let preGenerationMetadata: { memory: OpeningCapture['metadata']; server: OpeningCapture['metadata'] } | null = null;
  const emit = (event: HostEvent) => { for (const listener of listeners) listener(event); };
  try {
    target = adapter.identifyTarget();
    store = createOpeningDraftStore(adapter.sourceWindow.localStorage, target);
    initialDraft = store.load(); currentDraft = initialDraft;
  } catch (error) {
    initialError = creatorFailureOf(error, 'Could not read current chat messages. Save the chat, refresh, and retry.',
      { operation: 'load-draft', outcome: 'draft-unchanged', subject: { coreVersion: target?.coreVersion } });
  }
  const assertCurrent = () => {
    if (storageConflict) throw new CreatorError('Another window changed the draft. Reload to continue.');
    if (lifetime.signal.aborted || !target || !jsonEqual(adapter.identifyTarget(), target)) {
      throw new CreatorError('The current chat changed or was modified. This opening was stopped. Changed fields: /target.');
    }
  };
  const abort = () => {
    lifetime.abort();
    emit({ type: 'target-changed', message: { key: 'The current chat changed. Reopen the creator in the new chat.' } });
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
      emit({ type: 'storage-conflict', message: { key: 'Another window changed this draft. Your edits are preserved. Reload to continue.' } });
    }
  };
  // The shared storage owner does not receive events for its own writes.
  frameWindow.addEventListener('storage', onStorage);
  const onPageHide = () => lifetime.abort();
  frameWindow.addEventListener('pagehide', onPageHide, { once: true });

  const bounded = async <T>(operation: (signal: AbortSignal) => Promise<T>, ms = 20000): Promise<T> => {
    const check = () => {
      assertCurrent();
      if (preparingTarget) {
        const fields = openingConflicts(adapter.capture(), preparingTarget);
        if (fields.length) {
          throw new CreatorError('The chat changed while preparing the opening. This opening was stopped.', undefined,
            `The chat changed while preparing the opening. This opening was stopped. Changed fields: ${fields.join(', ')}. Check the current chat and retry.`);
        }
      }
    };
    check();
    const controller = new AbortController();
    activeControllers.add(controller);
    const stop = () => controller.abort();
    lifetime.signal.addEventListener('abort', stop, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const failed = new Promise<never>((_, reject) => {
      controller.signal.addEventListener('abort', () => reject(new CreatorError('The operation stopped or confirmation timed out. Check the saved result first.')), { once: true });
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
    if (!store || initialError) throw new CreatorError(initialError?.key ?? 'Cannot save without a reliable chat identity.', initialError?.params);
    store.save(draft); currentDraft = draft;
  };
  const locks = (): Map<string, Promise<void>> => {
    const owner = adapter.sourceWindow as Window & { [locksKey]?: Map<string, Promise<void>> };
    return owner[locksKey] ?? (owner[locksKey] = new Map<string, Promise<void>>());
  };
  const single = (operation: () => Promise<void>): Promise<void> => {
    if (!store) return Promise.reject(new CreatorError(initialError?.key ?? 'Cannot start without a reliable chat identity.', initialError?.params));
    const map = locks(); const old = map.get(store.key);
    if (old) return old;
    const key = store.key;
    const pending = operation().finally(() => {
      preparingTarget = null;
      if (map.get(key) === pending) map.delete(key);
    });
    map.set(key, pending); return pending;
  };
  const requireBaseline = (pending: OpeningPending, capture: OpeningCapture) => {
    const fields = openingConflicts(capture, pending.target, pending);
    if (fields.length) {
      throw new CreatorError('The target chat message was changed externally. Preserve the current record and investigate.', undefined,
        `The target chat message was changed externally. Preserve the current record and investigate. Changed fields: ${fields.join(', ')}.`);
    }
  };
  // Best-effort migration is limited to the exact book referenced by this chat.
  // Deleted, unfamiliar or unavailable books must not block opening/recovery.
  const maintainBook = async (name: string, existing?: OpeningWorldbook, includeChat = true) => {
    try { await bounded(() => adapter.unbindOpeningWorldbook(name, includeChat)); }
    catch { console.warn('Opening guide unlinking did not complete. It will retry on recovery.'); }
    try {
      const actual = existing ?? await bounded((signal) => adapter.readWorldbook(name, signal));
      if (!actual) return;
      const result = convertLegacyOpeningWorldbook(actual);
      if (!result.converted) return;
      await bounded(() => adapter.writeWorldbook(name, result.worldbook));
      const saved = await bounded((signal) => adapter.readWorldbook(name, signal));
      if (!jsonEqual(saved, result.worldbook)) console.warn('The converted legacy opening guide still requires save confirmation.');
    } catch { /* Keep the old book usable; conversion is not a submission gate. */ }
  };
  const finish = async (pending: OpeningPending, reload = true) => {
    save({ values: pending.values, step: currentDraft?.step ?? 4, pending: null });
    preGenerationMetadata = null;
    try { adapter.notifySkippedMvu(pending.mvu?.skipped ?? []); }
    catch { console.warn('The opening was saved; these fields were not written to MVU:', pending.mvu?.skipped ?? []); }
    emit({ type: 'progress', message: { key: reload ? 'Opening saved. Refreshing chat.' : 'Opening saved. Recovery records were cleaned up.' } });
    preparingTarget = null;
    if (!reload) return;
    try { await bounded(() => adapter.reload()); }
    catch {
      if (!lifetime.signal.aborted) emit({ type: 'progress', message: { key: 'Opening saved. Refresh chat to see the first turn.' } });
    }
  };
  const commit = async (pending: OpeningPending) => {
    preparingTarget = null;
    if (!jsonEqual(pending.target, target)) throw new CreatorError('The pending record belongs to another chat. Preserve its original content for investigation.');
    let server = await bounded((signal) => adapter.readChat(pending.target, signal));
    // The marker was saved together with this attempt's first turn and MVU.
    // Once present in the persisted target, never initialize it again: native
    // MVU may already have added its status bar or changed that message's state.
    if (hasOwnCompletion(server.message, pending)) {
      // This iframe may be stale. Defer chat-unbinding until a native reload;
      // book conversion and other bindings do not rewrite the completed chat.
      await maintainBook(pending.worldbookName, undefined, false);
      await finish(pending, false); return;
    }
    requireBaseline(pending, server);
    if (pending.mvu === null) requireInitial({ target: pending.target, message: pending.baseline.message }, true);
    const issues = [...validateOpeningStart(pending.values), ...validateOpeningRandomState(pending.target.coreVersion, pending.values), ...validateOpeningFirstText(pending.firstText, pending.values.opening.kind)];
    if (issues.length) throw new CreatorError('The pending opening could not be verified. Preserve its original content and update the creator.');
    let actual = await bounded((signal) => adapter.readWorldbook(pending.worldbookName, signal));
    emit({ type: 'progress', message: { key: 'Saving the opening guide worldbook.' } });
    if (!actual) {
      const desired = createOwnedWorldbook(pending);
      await bounded(() => adapter.createEmptyWorldbook(pending.worldbookName));
      // Creation and content persistence are two distinct writes. An interruption
      // here leaves an unowned object; retries must select a new attempt/name.
      await bounded(() => adapter.writeWorldbook(pending.worldbookName, desired));
      actual = await bounded((signal) => adapter.readWorldbook(pending.worldbookName, signal));
    }
    if (!actual || !hasOwnWorldbook(actual, pending)
      && server.worldbookName !== pending.worldbookName && adapter.capture().worldbookName !== pending.worldbookName) {
      throw new CreatorError('Writing the target worldbook is not confirmed. Retry with another worldbook.');
    }
    // The book is reference material; never bind or activate it automatically.
    // Recheck the server after book I/O before replacing the initial message.
    server = await bounded((signal) => adapter.readChat(pending.target, signal));
    if (hasOwnCompletion(server.message, pending)) { await finish(pending, false); return; }
    requireBaseline(pending, server);
    const memory = adapter.capture();
    requireBaseline(pending, memory);
    const message = createCommittedMessage(pending, server.message, memory.message);
    const metadata = { ...memory.metadata, ...server.metadata };
    // Native World Info updates live metadata before its debounced save. Keep
    // that whole value only while the persisted timed state has not advanced.
    if (preGenerationMetadata && memory.metadata.timedWorldInfo !== undefined
      && jsonEqual(preGenerationMetadata.memory.timedWorldInfo ?? null, preGenerationMetadata.server.timedWorldInfo ?? null)
      && !jsonEqual(memory.metadata.timedWorldInfo, preGenerationMetadata.memory.timedWorldInfo ?? null)
      && jsonEqual(server.metadata.timedWorldInfo ?? null, preGenerationMetadata.server.timedWorldInfo ?? null)) {
      metadata.timedWorldInfo = memory.metadata.timedWorldInfo;
    }
    // Remove only this attempt's old binding in the same save as the first turn.
    if (metadata.world_info === pending.worldbookName) delete metadata.world_info;
    emit({ type: 'progress', message: { key: 'Saving the first turn and verifying the server result.' } });
    try {
      await bounded(() => adapter.setMessage(pending.target, message));
      await bounded(() => adapter.saveChat(metadata));
    } catch {
      assertCurrent(); // Unknown save result is resolved below, never assumed failed.
    }
    server = await bounded((signal) => adapter.readChat(pending.target, signal));
    if (!hasOwnCompletion(server.message, pending)) {
      const fields = [...new Set([`/message/extra/${OPENING_OWNERSHIP_KEY}`, ...openingConflicts(server, pending.target, pending)])];
      throw new CreatorError('The saved result still needs confirmation.', undefined,
        `The saved result still needs confirmation. Changed fields: ${fields.join(', ')}. Opening settings are preserved. Continue submitting the same first turn.`);
    }
    await maintainBook(pending.worldbookName, actual);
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
      if (currentDraft?.pending) throw new CreatorError('An opening is pending. Complete the same first turn first.');
      save({ values: openingDraftSchema.parse(values), step, pending: null });
    },
    start(values: OpeningDraft, step: number): Promise<void> {
      return single(async () => {
        if (currentDraft?.pending) return commit(currentDraft.pending);
        preGenerationMetadata = null;
        const frozen = openingDraftSchema.parse(values);
        const issues = [...validateOpeningStart(frozen), ...validateOpeningRandomState(target?.coreVersion ?? '', frozen)];
        if (issues.length) throw new OpeningRuleError(issues[0]!.code);
        save({ values: frozen, step, pending: null });
        const baseline = adapter.capture();
        preparingTarget = baseline.target;
        const server = await bounded((signal) => adapter.readChat(baseline.target, signal));
        const fields = openingConflicts(server, baseline.target);
        if (fields.length) {
          throw new CreatorError('The initial message cannot be replaced safely. The opening was stopped.', undefined,
            `The initial message cannot be replaced safely. The opening was stopped. Changed fields: ${fields.join(', ')}. Check the chat and retry.`);
        }
        const mvu = await bounded(() => prepareOpeningMvu(messageValues(baseline.message), frozen, adapter.validateMvu));
        const attemptId = uuidv4();
        const settingEntries = createOpeningSettingEntries(frozen);
        const settingText = settingEntries.map((entry) => entry.content).join('\n\n');
        emit({ type: 'progress', message: { key: frozen.opening.kind === 'generated' ? 'Preparing the first story turn.' : 'Preparing the opening.' } });
        let firstText: string;
        if (frozen.opening.kind === 'fixed') firstText = frozen.opening.text;
        else {
          preGenerationMetadata = { memory: baseline.metadata, server: server.metadata };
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
        if (textIssues.length) throw new OpeningRuleError(textIssues[0]!);
        const pending = openingPendingSchema.parse({ attemptId, target: baseline.target,
          baseline: { message: baseline.message, worldbookName: baseline.worldbookName },
          values: frozen, firstText, settingEntries, mvu, worldbookName: `道渊开局 · ${attemptId}` });
        // bounded() has already checked the target and replaceable text after generation.
        save({ values: frozen, step, pending });
        await commit(pending);
      });
    },
    resume: (): Promise<void> => single(async () => {
      if (!currentDraft?.pending) throw new CreatorError('The current chat has no pending opening.');
      await commit(currentDraft.pending);
    }),
    retryWithNewWorldbook: (): Promise<void> => single(async () => {
      const old = currentDraft?.pending;
      if (!old) throw new CreatorError('The current chat has no pending opening.');
      const server = await bounded((signal) => adapter.readChat(old.target, signal));
      const fields = [...new Set([...openingConflicts(server, old.target), ...openingConflicts(adapter.capture(), old.target)])];
      if (fields.length) {
        throw new CreatorError('The original chat message changed. Continue verifying the same opening; the target worldbook cannot change.', undefined,
          `The original chat message changed. Continue verifying the same opening; the target worldbook cannot change. Changed fields: ${fields.join(', ')}.`);
      }
      const existing = await bounded((signal) => adapter.readWorldbook(old.worldbookName, signal));
      if (existing && hasOwnWorldbook(existing, old)) {
        throw new CreatorError('The target worldbook has an opening record. Choose Continue opening to keep the same opening content.');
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
      if (currentDraft?.pending) throw new CreatorError('An opening is pending. Continue submitting it and retain the recovery record.');
      store?.reset(); initialError = null; currentDraft = null;
    },
    reloadDraft: () => { currentDraft = store?.load() ?? null; preGenerationMetadata = null; initialError = null; storageConflict = false; return currentDraft; },
    legacyPresets: () => readLegacyOpeningPresets(adapter.sourceWindow.localStorage),
    rawLegacyPresets: () => adapter.sourceWindow.localStorage.getItem('daoyuanCharacterPresets'),
    subscribe: (listener: (event: HostEvent) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    dispose: () => {
      lifetime.abort(); unsubscribe(); listeners.clear();
      frameWindow.removeEventListener('storage', onStorage);
      frameWindow.removeEventListener('pagehide', onPageHide);
    },
  };
}
export type CharacterCreatorHost = ReturnType<typeof createCharacterCreatorSession>;
