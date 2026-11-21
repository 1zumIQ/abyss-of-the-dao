import { v4 as uuidv4 } from 'uuid';
import { canonicalizeJson } from '@daoyuan/schema/canonical-json';
import { OpeningRuleError } from '@daoyuan/domain/opening/issues';
import { openingDraftSchema, type OpeningDraft } from '@daoyuan/domain/opening/draft';
import { validateOpeningFirstText } from '@daoyuan/domain/opening/contracts';
import { validateOpeningStart } from '@daoyuan/rules/opening';
import { z } from 'zod';
import { validateOpeningRandomState } from '@daoyuan/card-data/opening';
import {
  OPENING_OWNERSHIP_KEY, OPENING_SETUP_KEY, OPENING_REPLY_KEY, jsonObjectSchema, openingCompletionCodec, openingMessageSchema, openingOwnershipCodec, openingWorldbookReceiptCodec,
  openingSetupReceiptCodec, openingReplyReceiptCodec,
  openingPendingSchema, type OpeningChatDraft, type OpeningPending, type OpeningSinglePending, type OpeningTwoPending, type OpeningTarget,
} from '../persistence/contracts';
import {
  createConsoleHostFailureReporter, createHostOperationScope, readAbortReason, readHostFailureReason, readHostOperationEnding,
  waitForHostState, type HostFailureReporter, type HostOperationScope,
} from '@daoyuan/tavern-runtime/host-operations';
import { createOpeningDraftStore, OpeningStorageError, openingDraftKey, type OpeningDraftStore } from '../persistence/chat-draft';
import { createOpeningRecoveryStore } from '../persistence/opening-recovery';
import { CreatorError, type CreatorMessage } from '../i18n';
import { creatorFailureOf, isCreatorOutcome, isReportableCreatorFailure, recordCreatorFailureTrace, type CreatorFeedback } from '../diagnostics';
import { readLegacyOpeningPresets } from '../persistence/legacy-presets';
import { prepareOpeningMvu } from './mvu-update';
import { createOpeningStatData, isUnstartedMvu } from './initial-state';
import { createOpeningSettingEntries } from './opening-setting';
import { convertLegacyOpeningSetting, convertLegacyOpeningWorldbook } from './legacy-worldbook';
import {
  createTavernOpeningAdapter, LONG_HOST_TIMEOUT_MS, messageValues, worldbookSchema,
  type OpeningCapture, type OpeningMessage, type OpeningWorldbook, type TavernOpeningAdapter,
} from './tavern-adapter';

type HostEvent = { type: 'target-changed' | 'storage-conflict' | 'progress'; message: CreatorMessage };
type StickyHostEvent = HostEvent & { type: 'target-changed' | 'storage-conflict' };
const consoleReporter = createConsoleHostFailureReporter('DaoYuan Character Creator');
/** Host failures and defects reach the console; expected checks and outcomes reach the UI only. */
const reporter: HostFailureReporter = (report) => {
  if (isReportableCreatorFailure(report.error)) consoleReporter(report);
};
const jsonEqual = (a: unknown, b: unknown) => canonicalizeJson(a) === canonicalizeJson(b);
const OPENING_PLACEHOLDER = '[重塑仙缘]';

function openingConflicts(
  capture: Pick<OpeningCapture, 'target' | 'message'> & { messageCount?: number; reply?: OpeningMessage | null },
  target: OpeningTarget, pending?: OpeningPending,
): string[] {
  const fields: string[] = [];
  if (!jsonEqual(capture.target, target)) fields.push('/target');
  const setup = pending?.layout === 'two-message' && hasOwnSetup(capture.message, pending);
  const reply = setup && capture.reply && hasOwnReply(capture.reply, pending);
  if (capture.messageCount !== undefined && capture.messageCount !== (reply ? 2 : 1)) fields.push('/messageCount');
  const message = capture.message;
  if ((message.swipe_id ?? 0) !== target.swipeId) fields.push('/message/swipe_id');
  if (message.is_user) fields.push('/message/is_user');
  if (message.is_system) fields.push('/message/is_system');
  if (message.extra?.type === 'narrator' && !setup) fields.push('/message/extra/type');
  const ownCompletion = pending !== undefined && hasOwnCompletion(message, pending);
  const text = setup ? setupDisplayText(pending, !ownCompletion)
    : ownCompletion && pending.layout === 'single-message' ? pending.firstText : OPENING_PLACEHOLDER;
  // Match the creator Regex's substring semantics. Native MVU and display
  // scripts can add content around the opening without replacing it.
  if (!message.mes.includes(text)) fields.push('/message/mes');
  const swipe = message.swipes?.[target.swipeId];
  if (swipe !== undefined && !swipe.includes(text)) fields.push(`/message/swipes/${target.swipeId}`);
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

function preserveActiveEjsFlag(message: OpeningMessage, memory: OpeningMessage, swipeId: number): void {
  if (Array.isArray(memory.is_ejs_processed) && memory.is_ejs_processed[swipeId] === true) {
    const flags = Array.isArray(message.is_ejs_processed) ? [...message.is_ejs_processed] : [];
    while (flags.length <= swipeId) flags.push(null);
    flags[swipeId] = true; message.is_ejs_processed = flags;
  }
}

function createCommittedMessage(pending: OpeningPending, server: OpeningMessage, memory: OpeningMessage): OpeningMessage {
  const message = structuredClone(server);
  const swipeId = pending.target.swipeId;
  // Rendering can advance this flag without saving. Preserve that active flag
  // while keeping the server's other swipe state.
  preserveActiveEjsFlag(message, memory, swipeId);
  const receiptData = { attemptId: pending.attemptId, worldbookName: pending.worldbookName };
  const receiptKey = pending.layout === 'two-message' ? OPENING_SETUP_KEY : OPENING_OWNERSHIP_KEY;
  const receipt = pending.layout === 'two-message' ? openingSetupReceiptCodec.encode(receiptData)
    : openingCompletionCodec.encode({ ...receiptData, layout: pending.layout });
  const text = pending.layout === 'two-message' ? setupDisplayText(pending, true) : pending.firstText;
  const statData = pending.mvu?.statData ?? jsonObjectSchema.parse(createOpeningStatData(pending.values));
  const data: ReturnType<typeof messageValues> = { ...messageValues(message), stat_data: statData };
  if (pending.layout === 'two-message') {
    // Native initialization can still be waiting for its debounced save. Keep
    // its required baseline metadata without restoring unrelated deleted fields.
    const initialized = messageValues(pending.baseline.message);
    for (const key of ['schema', 'initialized_lorebooks']) {
      if (!Object.hasOwn(data, key) && Object.hasOwn(initialized, key)) data[key] = initialized[key]!;
    }
  }
  // Replace the whole text, including a tolerated display label: its script
  // reapplies that label, and the saved first turn stays the validated text.
  message.mes = text;
  if (message.swipes) message.swipes[swipeId] = text;
  message.variables ??= Array.from({ length: message.swipes?.length ?? swipeId + 1 }, () => ({}));
  if (Array.isArray(message.variables)) {
    while (message.variables.length <= swipeId) message.variables.push({});
    message.variables[swipeId] = data;
  } else message.variables[String(swipeId)] = data;
  message.extra = { ...message.extra, [receiptKey]: receipt };
  if (pending.layout === 'two-message') {
    message.extra.type = 'narrator';
    delete message.extra.display_text;
  }
  if (message.swipe_info !== undefined) {
    const info = z.array(jsonObjectSchema).parse(message.swipe_info);
    const active = jsonObjectSchema.parse(info[swipeId]);
    const extra = { ...jsonObjectSchema.parse(active.extra ?? {}), [receiptKey]: receipt };
    if (pending.layout === 'two-message') { extra.type = 'narrator'; delete extra.display_text; }
    info[swipeId] = { ...active, extra };
    message.swipe_info = info;
  }
  return openingMessageSchema.parse(message);
}

function hasOwnCompletion(message: OpeningMessage, pending: OpeningPending): boolean {
  const decoded = openingCompletionCodec.safeDecode(message.extra?.[OPENING_OWNERSHIP_KEY]);
  return decoded.success && decoded.data.data.attemptId === pending.attemptId
    && decoded.data.data.worldbookName === pending.worldbookName && decoded.data.data.layout === pending.layout;
}

function setupDisplayText(pending: OpeningTwoPending, unfinished = false): string {
  // Floor zero expands Tavern macros before sanitizing HTML. Display profile
  // facts literally; Helper refreshes can bypass Tavern's display_text field.
  // The canonical facts stay unchanged in pending and in the model prompt.
  const text = pending.setupText.replace(/[&<>{}\[\]`~]/gu, (character) => `&#${character.codePointAt(0)};`);
  return `<pre>${text}</pre>${unfinished ? `\n\n${OPENING_PLACEHOLDER}` : ''}`;
}

function hasOwnSetup(message: OpeningMessage, pending: OpeningTwoPending): boolean {
  const receipt = openingSetupReceiptCodec.safeDecode(message.extra?.[OPENING_SETUP_KEY]);
  return receipt.success && receipt.data.data.attemptId === pending.attemptId
    && receipt.data.data.worldbookName === pending.worldbookName;
}

function hasOwnReply(message: OpeningMessage, pending: OpeningTwoPending): boolean {
  const receipt = openingReplyReceiptCodec.safeDecode(message.extra?.[OPENING_REPLY_KEY]);
  return receipt.success && receipt.data.data.attemptId === pending.attemptId
    && receipt.data.data.worldbookName === pending.worldbookName && !message.is_user && !message.is_system;
}

function hasParsedReply(message: OpeningMessage, pending: OpeningTwoPending): boolean {
  const variables = messageValues(message);
  return hasOwnReply(message, pending) && message.mes.includes('<StatusPlaceHolderImpl/>')
    && jsonObjectSchema.safeParse(variables.stat_data).success && Object.hasOwn(variables, 'schema');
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
export function createCharacterCreatorHost(frameWindow: Window) {
  return createCharacterCreatorSession(createTavernOpeningAdapter(frameWindow), frameWindow);
}

export async function createCharacterCreatorSession(adapter: TavernOpeningAdapter, frameWindow: Window) {
  const listeners = new Set<(event: HostEvent) => void>();
  // A chat change invalidates the session; pagehide and dispose end it.
  const session = createHostOperationScope({ operation: 'creator session' });
  // Another window's draft write supersedes the operations started from this one.
  let draftEpoch = session.child('draft epoch');
  // Invalidation and conflicts outlast their event, so a later subscriber sees them.
  const sticky = new Map<StickyHostEvent['type'], StickyHostEvent>();
  let store: OpeningDraftStore | null = null;
  let recovery: ReturnType<typeof createOpeningRecoveryStore> | null = null;
  let recoveryLoaded = false;
  let legacyPending = false;
  let target: OpeningTarget | null = null;
  let initialError: CreatorFeedback | null = null;
  let initialSaveError: CreatorFeedback | null = null;
  let initialDraft: OpeningChatDraft | null = null;
  let currentDraft: OpeningChatDraft | null = null;
  let preparing: OpeningTarget | OpeningTwoPending | null = null;
  let preGenerationMetadata: { memory: OpeningCapture['metadata']; server: OpeningCapture['metadata'] } | null = null;
  const emit = (event: HostEvent) => {
    if (event.type !== 'progress') sticky.set(event.type, { ...event, type: event.type });
    for (const listener of listeners) listener(event);
  };
  try {
    target = adapter.identifyTarget();
    recovery = createOpeningRecoveryStore(adapter.sourceWindow, openingDraftKey(target));
  } catch (error) {
    initialError = creatorFailureOf(error, 'Could not read current chat messages. Save the chat, refresh, and retry.',
      { operation: 'load-draft', outcome: 'draft-unchanged', subject: { coreVersion: target?.coreVersion } });
  }
  const assertCurrent = () => {
    if (sticky.has('storage-conflict')) throw new CreatorError('Another window changed the draft. Reload to continue.');
    if (session.ended || !target || !jsonEqual(adapter.identifyTarget(), target)) {
      throw new CreatorError('The current chat changed or was modified. This opening was stopped. Changed fields: /target.');
    }
  };
  const isCurrent = () => {
    if (session.ended) return false;
    try { return !target || jsonEqual(adapter.identifyTarget(), target); }
    catch { return false; }
  };
  adapter.chatChanged(session, () => {
    if (isCurrent()) return;
    // An unreadable new target also invalidates this session.
    session.end('session-invalid');
    emit({ type: 'target-changed', message: { key: 'The current chat changed. Reopen the creator in the new chat.' } });
  });
  const reportStorageConflict = () => {
    draftEpoch.end('superseded');
    emit({ type: 'storage-conflict', message: { key: 'Another window changed this draft. Your edits are preserved. Reload to continue.' } });
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === store?.key && store.hasExternalChange()) reportStorageConflict();
  };
  // The shared storage owner does not receive events for its own writes.
  frameWindow.addEventListener('storage', onStorage);
  session.defer(() => frameWindow.removeEventListener('storage', onStorage));
  const onPageHide = () => session.end('disposed');
  frameWindow.addEventListener('pagehide', onPageHide, { once: true });
  session.defer(() => frameWindow.removeEventListener('pagehide', onPageHide));

  const loadDraft = async () => {
    if (!target || !recovery) return null;
    // Read recovery first so a reset of the local draft cannot discard an
    // incomplete opening. Ordinary draft access can fail independently.
    recoveryLoaded = false;
    const savedRecovery = await recovery.load();
    recoveryLoaded = true;
    let local: OpeningChatDraft | null = null;
    try {
      store ??= createOpeningDraftStore(adapter.sourceWindow.localStorage, target);
      local = store.load();
      initialSaveError = null;
    } catch (error) {
      if (store && !(error instanceof OpeningStorageError && error.code === 'unavailable')) throw error;
      initialSaveError = creatorFailureOf(error, 'The draft is not saved. Export a backup.',
        { operation: 'load-draft', outcome: 'draft-unchanged', subject: { coreVersion: target.coreVersion } });
    }
    legacyPending = Boolean(local?.pending);
    return savedRecovery ? { ...savedRecovery, values: savedRecovery.pending.values } : local;
  };
  try { initialDraft = await loadDraft(); currentDraft = initialDraft; }
  catch (error) {
    initialError = creatorFailureOf(error, 'Could not read current chat messages. Save the chat, refresh, and retry.',
      { operation: 'load-draft', outcome: 'draft-unchanged', subject: { coreVersion: target?.coreVersion } });
  }

  /** Stops an ended opening, a changed chat, and a target that no longer matches what this opening prepared. */
  const assertActive = (scope: HostOperationScope) => { scope.throwIfEnded(); assertCurrent(); };
  const check = (scope: HostOperationScope) => {
    assertActive(scope);
    if (preparing) {
      const expectedTarget = 'layout' in preparing ? preparing.target : preparing;
      const pending = 'layout' in preparing ? preparing : undefined;
      const fields = openingConflicts(adapter.capture(), expectedTarget, pending);
      if (fields.length) {
        throw new CreatorError('The chat changed while preparing the opening. This opening was stopped.', undefined,
          `The chat changed while preparing the opening. This opening was stopped. Changed fields: ${fields.join(', ')}. Check the current chat and retry.`);
      }
    }
  };
  /** One host step: the opening must still hold before and after it. */
  const checked = async <T>(scope: HostOperationScope, run: () => Promise<T> | T): Promise<T> => {
    check(scope);
    const value = await run();
    check(scope); return value;
  };
  const assertDraftCurrent = () => {
    assertCurrent();
    try {
      if (store?.hasExternalChange()) throw new OpeningStorageError('conflict', 'Another window changed the draft. Reload to continue.');
    } catch (error) {
      if (!(error instanceof OpeningStorageError && error.code === 'unavailable') || legacyPending) throw error;
    }
  };
  const saveRecovery = async (scope: HostOperationScope, pending: OpeningPending, step: number) => {
    scope.throwIfEnded();
    assertDraftCurrent();
    await recovery!.save({ step, pending });
    currentDraft = { values: pending.values, step, pending };
    assertActive(scope);
    assertDraftCurrent();
  };
  /**
   * Runs one opening action as its own operation, so its failure reports once
   * with a trace. Expected endings reach the UI as the existing Creator messages.
   */
  const run = async (scope: HostOperationScope, work: (scope: HostOperationScope) => Promise<void>): Promise<void> => {
    try {
      await work(scope);
      scope.end('completed');
    } catch (error) {
      const ending = readHostOperationEnding(error) ?? (scope.ended ? readHostOperationEnding(readAbortReason(scope.signal)) : null);
      let failure = error;
      if (ending !== null && ending !== 'completed') {
        scope.end(ending);
        // A late error after an ending is its consequence; the ending says what happened.
        if (!isCreatorOutcome(error)) failure = readAbortReason(scope.signal);
      } else scope.fail(error);
      recordCreatorFailureTrace(failure, scope.traceId);
      if (failure instanceof OpeningStorageError && failure.code === 'conflict') reportStorageConflict();
      throw failure;
    } finally { preparing = null; }
  };
  /** One opening action per chat across every Tavern frame; writes it submitted keep the chat until they settle. */
  const single = (operation: string, work: (scope: HostOperationScope) => Promise<void>): Promise<void> => {
    if (!target || initialError) return Promise.reject(new CreatorError(initialError?.key ?? 'Cannot start without a reliable chat identity.', initialError?.params));
    const scope = createHostOperationScope({ operation, reporter, signal: draftEpoch.signal });
    return adapter.exclusive(scope, openingDraftKey(target), () => run(scope, work));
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
  const maintainBook = async (scope: HostOperationScope, name: string, existing?: OpeningWorldbook, includeChat = true) => {
    try { await checked(scope, () => adapter.unbindOpeningWorldbook(scope, name, includeChat)); }
    catch {
      scope.throwIfEnded();
      console.warn('Opening guide unlinking did not complete. It will retry on recovery.');
    }
    try {
      const actual = existing ?? await checked(scope, () => adapter.readWorldbook(scope, name));
      if (!actual) return;
      const result = convertLegacyOpeningWorldbook(actual);
      if (!result.converted) return;
      await checked(scope, () => adapter.writeWorldbook(scope, name, result.worldbook));
      const saved = await checked(scope, () => adapter.readWorldbook(scope, name));
      if (!jsonEqual(saved, result.worldbook)) console.warn('The converted legacy opening guide still requires save confirmation.');
    } catch {
      // Keep the old book usable; conversion is not a submission gate.
      scope.throwIfEnded();
    }
  };
  const finish = async (scope: HostOperationScope, pending: OpeningPending, reload = true) => {
    assertDraftCurrent();
    const draft = { values: pending.values, step: currentDraft?.step ?? 4, pending: null };
    // Clear the historical pending value first so it cannot reappear after the
    // IndexedDB checkpoint is deleted. Keep the user's editable draft.
    if (legacyPending) {
      store!.save(draft);
      legacyPending = false;
    }
    await recovery!.clear();
    currentDraft = draft;
    preGenerationMetadata = null;
    try { adapter.notifySkippedMvu(pending.mvu?.skipped ?? []); }
    catch { console.warn('The opening was saved; these fields were not written to MVU:', pending.mvu?.skipped ?? []); }
    emit({ type: 'progress', message: { key: reload ? 'Opening saved. Refreshing chat.' : 'Opening saved. Recovery records were cleaned up.' } });
    preparing = null;
    if (!reload) return;
    try { await checked(scope, () => adapter.reload(scope)); }
    catch {
      if (!session.ended) emit({ type: 'progress', message: { key: 'Opening saved. Refresh chat to see the first turn.' } });
    }
  };
  const prepareWorldbook = async (scope: HostOperationScope, pending: OpeningPending, server: OpeningCapture) => {
    let actual = await checked(scope, () => adapter.readWorldbook(scope, pending.worldbookName));
    emit({ type: 'progress', message: { key: 'Saving the opening guide worldbook.' } });
    if (!actual) {
      const desired = createOwnedWorldbook(pending);
      await checked(scope, () => adapter.createEmptyWorldbook(scope, pending.worldbookName));
      // Creation and content persistence are two distinct writes. An interruption
      // here leaves an unowned object; retries must select a new attempt/name.
      await checked(scope, () => adapter.writeWorldbook(scope, pending.worldbookName, desired));
      actual = await checked(scope, () => adapter.readWorldbook(scope, pending.worldbookName));
    }
    if (!actual || !hasOwnWorldbook(actual, pending)
      && server.worldbookName !== pending.worldbookName && adapter.capture().worldbookName !== pending.worldbookName) {
      throw new CreatorError('Writing the target worldbook is not confirmed. Retry with another worldbook.');
    }
    return actual;
  };
  const mergeMetadata = (memory: OpeningCapture, server: OpeningCapture, pending: OpeningPending) => {
    const metadata = { ...memory.metadata, ...server.metadata };
    // Native generation may advance timed effects before its debounced save.
    if (preGenerationMetadata && memory.metadata.timedWorldInfo !== undefined
      && jsonEqual(preGenerationMetadata.memory.timedWorldInfo ?? null, preGenerationMetadata.server.timedWorldInfo ?? null)
      && !jsonEqual(memory.metadata.timedWorldInfo, preGenerationMetadata.memory.timedWorldInfo ?? null)
      && jsonEqual(server.metadata.timedWorldInfo ?? null, preGenerationMetadata.server.timedWorldInfo ?? null)) {
      metadata.timedWorldInfo = memory.metadata.timedWorldInfo;
    }
    if (metadata.world_info === pending.worldbookName) delete metadata.world_info;
    return metadata;
  };
  const commitSingle = async (scope: HostOperationScope, pending: OpeningSinglePending) => {
    preparing = null;
    let server = await checked(scope, () => adapter.readChat(scope, pending.target));
    // The marker was saved together with this attempt's first turn and MVU.
    // Once present in the persisted target, never initialize it again: native
    // MVU may already have added its status bar or changed that message's state.
    if (hasOwnCompletion(server.message, pending)) {
      // This iframe may be stale. Defer chat-unbinding until a native reload;
      // book conversion and other bindings do not rewrite the completed chat.
      await maintainBook(scope, pending.worldbookName, undefined, false);
      await finish(scope, pending, false); return;
    }
    requireBaseline(pending, server);
    if (pending.mvu === null) requireInitial({ target: pending.target, message: pending.baseline.message }, true);
    const issues = [...validateOpeningStart(pending.values), ...validateOpeningRandomState(pending.target.coreVersion, pending.values), ...validateOpeningFirstText(pending.firstText, pending.values.opening.kind)];
    if (issues.length) throw new CreatorError('The pending opening could not be verified. Preserve its original content and update the creator.');
    const actual = await prepareWorldbook(scope, pending, server);
    // The book is reference material; never bind or activate it automatically.
    // Recheck the server after book I/O before replacing the initial message.
    server = await checked(scope, () => adapter.readChat(scope, pending.target));
    if (hasOwnCompletion(server.message, pending)) { await finish(scope, pending, false); return; }
    requireBaseline(pending, server);
    const memory = adapter.capture();
    requireBaseline(pending, memory);
    const message = createCommittedMessage(pending, server.message, memory.message);
    const metadata = mergeMetadata(memory, server, pending);
    emit({ type: 'progress', message: { key: 'Saving the first turn and verifying the server result.' } });
    try {
      await checked(scope, () => adapter.setMessage(pending.target, message));
      await checked(scope, () => adapter.saveChat(scope, metadata));
    } catch {
      assertActive(scope); // Unknown save result is resolved below, never assumed failed.
    }
    server = await checked(scope, () => adapter.readChat(scope, pending.target));
    if (!hasOwnCompletion(server.message, pending)) {
      const fields = [...new Set([`/message/extra/${OPENING_OWNERSHIP_KEY}`, ...openingConflicts(server, pending.target, pending)])];
      throw new CreatorError('The saved result still needs confirmation.', undefined,
        `The saved result still needs confirmation. Changed fields: ${fields.join(', ')}. Opening settings are preserved. Continue submitting the same first turn.`);
    }
    await maintainBook(scope, pending.worldbookName, actual);
    await finish(scope, pending);
  };

  const commitTwo = async (scope: HostOperationScope, initial: OpeningTwoPending) => {
    let pending = initial;
    preparing = null;
    let server = await checked(scope, () => adapter.readChat(scope, pending.target));
    if (hasOwnCompletion(server.message, pending)) {
      await maintainBook(scope, pending.worldbookName, undefined, false);
      await finish(scope, pending, false); return;
    }
    const issues = [...validateOpeningStart(pending.values), ...validateOpeningRandomState(pending.target.coreVersion, pending.values)];
    const textIssues = pending.firstText === null ? [] : validateOpeningFirstText(pending.firstText, pending.values.opening.kind);
    if (issues.length || textIssues.length) throw new CreatorError('The pending opening could not be verified. Preserve its original content and update the creator.');
    requireBaseline(pending, server);
    requireBaseline(pending, adapter.capture());
    const actual = await prepareWorldbook(scope, pending, server);
    server = await checked(scope, () => adapter.readChat(scope, pending.target));
    requireBaseline(pending, server);
    let memory = adapter.capture();
    requireBaseline(pending, memory);
    preparing = pending;
    if (!hasOwnSetup(server.message, pending)) {
      // A previous save may have changed only memory. Reuse the same frozen setup.
      const message = createCommittedMessage(pending, server.message, memory.message);
      const metadata = { ...memory.metadata, ...server.metadata };
      if (metadata.world_info === pending.worldbookName) delete metadata.world_info;
      try {
        await checked(scope, () => adapter.setMessage(pending.target, message));
        await checked(scope, () => adapter.saveChat(scope, metadata));
      } catch { assertActive(scope); }
      server = await checked(scope, () => adapter.readChat(scope, pending.target));
      if (!hasOwnSetup(server.message, pending)) throw new CreatorError('The saved result still needs confirmation.');
    }
    if (pending.firstText === null) {
      memory = adapter.capture();
      preGenerationMetadata = { memory: memory.metadata, server: server.metadata };
      emit({ type: 'progress', message: { key: 'Preparing the first story turn.' } });
      const firstText = await checked(scope, () => adapter.generate(scope, pending.attemptId,
        '根据当前预设和世界书规则，结合第零楼的开局资料与情景撰写开局首轮。', pending.setupText));
      const textIssues = validateOpeningFirstText(firstText, pending.values.opening.kind);
      if (textIssues.length) throw new OpeningRuleError(textIssues[0]!);
      pending = { ...pending, firstText };
      // Keep the returned story in memory if its checkpoint cannot commit.
      const step = currentDraft?.step ?? 4;
      currentDraft = { values: pending.values, step, pending };
      await saveRecovery(scope, pending, step);
    }
    preparing = pending;
    // Only native message creation emits the receive event that MVU owns. Never
    // recreate or replay it when an interrupted request already left this reply.
    server = await checked(scope, () => adapter.readChat(scope, pending.target));
    requireBaseline(pending, server);
    memory = adapter.capture();
    requireBaseline(pending, memory);
    if (!memory.reply && server.reply) throw new CreatorError('The current chat changed or was modified. This opening was stopped. Changed fields: /target.');
    if (!memory.reply) {
      const firstText = pending.firstText;
      const extra = { [OPENING_REPLY_KEY]: openingReplyReceiptCodec.encode({ attemptId: pending.attemptId, worldbookName: pending.worldbookName }) };
      // MVU listens for the reply only once it has initialized, which a page reload restarts.
      try { await checked(scope, () => adapter.waitForMvu(scope)); }
      catch (error) {
        if (readHostFailureReason(error) !== 'host-operation-timeout') throw error;
        throw new CreatorError('MVU variables for this opening are not initialized. Check MVU and the variable script before retrying.', undefined, undefined, { cause: error });
      }
      try { await checked(scope, () => adapter.appendReply(scope, firstText!, extra)); }
      catch { assertActive(scope); }
    }
    memory = adapter.capture();
    requireBaseline(pending, memory);
    if (!memory.reply) throw new CreatorError('The saved result still needs confirmation.');
    try {
      // MVU can throttle MESSAGE_RECEIVED, so the native creator may return
      // before parsing finishes. Observe its result without replaying the event.
      await checked(scope, () => waitForHostState(scope, { hostOperation: 'waitForMvuReply', timeoutMs: LONG_HOST_TIMEOUT_MS }, () => {
        const current = adapter.capture();
        requireBaseline(pending, current);
        return current.reply && hasParsedReply(current.reply, pending) ? current : undefined;
      }));
    } catch (error) {
      assertActive(scope);
      const current = adapter.capture();
      requireBaseline(pending, current);
      if (!current.reply || !hasParsedReply(current.reply, pending)) {
        throw new CreatorError('MVU has not finished processing the opening reply. Check MVU, retry its update, then continue the opening.', undefined, undefined, { cause: error });
      }
    }
    server = await checked(scope, () => adapter.readChat(scope, pending.target));
    requireBaseline(pending, server);
    memory = adapter.capture();
    requireBaseline(pending, memory);
    // Native MVU owns floor one's variables. Finalization changes only the setup
    // text/receipt and saves the current chat; it never restores that reply's data.
    const message = structuredClone(server.message);
    preserveActiveEjsFlag(message, memory.message, pending.target.swipeId);
    message.mes = setupDisplayText(pending);
    if (message.swipes) message.swipes[pending.target.swipeId] = message.mes;
    message.extra = { ...message.extra, [OPENING_OWNERSHIP_KEY]: openingCompletionCodec.encode({
      attemptId: pending.attemptId, worldbookName: pending.worldbookName, layout: pending.layout,
    }) };
    delete message.extra.display_text;
    if (Array.isArray(message.swipe_info)) {
      const info = jsonObjectSchema.parse(message.swipe_info[pending.target.swipeId]);
      const extra: ReturnType<typeof messageValues> = { ...jsonObjectSchema.parse(info.extra ?? {}), [OPENING_OWNERSHIP_KEY]: message.extra[OPENING_OWNERSHIP_KEY]! };
      delete extra.display_text;
      message.swipe_info[pending.target.swipeId] = { ...info, extra };
    }
    const metadata = mergeMetadata(memory, server, pending);
    preparing = null;
    try {
      await checked(scope, () => adapter.setMessage(pending.target, message));
      await checked(scope, () => adapter.saveChat(scope, metadata));
    } catch { assertActive(scope); }
    server = await checked(scope, () => adapter.readChat(scope, pending.target));
    if (!hasOwnCompletion(server.message, pending) || !server.reply || !hasParsedReply(server.reply, pending)) {
      throw new CreatorError('The saved result still needs confirmation.');
    }
    await maintainBook(scope, pending.worldbookName, actual);
    await finish(scope, pending);
  };
  const commit = async (scope: HostOperationScope, pending: OpeningPending, step: number) => {
    if (!jsonEqual(pending.target, target)) throw new CreatorError('The pending record belongs to another chat. Preserve its original content for investigation.');
    await saveRecovery(scope, pending, step);
    await (pending.layout === 'two-message' ? commitTwo(scope, pending) : commitSingle(scope, pending));
  };

  return {
    target, initialDraft, initialError, initialSaveError,
    /**
     * Best-effort upkeep of a completed opening before the UI mounts. It never
     * rejects: the session keeps any invalidation or conflict it waited through.
     */
    maintainCompletedOpening: async (): Promise<void> => {
      try {
        if (!target || initialError || currentDraft?.pending) return;
        const completion = adapter.completedOpening();
        if (!completion || completion.worldbookName !== `道渊开局 · ${completion.attemptId}`) return;
        await single('completed opening maintenance', (scope) => maintainBook(scope, completion.worldbookName));
      } catch { /* Recovery retries maintenance; its failure is already reported. */ }
    },
    /** Whether this session still serves the frame's current chat. */
    isCurrent,
    saveDraft(values: OpeningDraft, step: number): void {
      if (currentDraft?.pending) throw new CreatorError('An opening is pending. Complete the same first turn first.');
      assertCurrent();
      if (!store || initialError) throw new CreatorError(initialError?.key ?? initialSaveError?.key ?? 'Cannot save without a reliable chat identity.');
      store.save({ values: openingDraftSchema.parse(values), step, pending: null });
    },
    start(values: OpeningDraft, step: number): Promise<void> {
      return single('opening start', async (scope) => {
        if (currentDraft?.pending) return commit(scope, currentDraft.pending, currentDraft.step);
        preGenerationMetadata = null;
        const frozen = openingDraftSchema.parse(values);
        const issues = [...validateOpeningStart(frozen), ...validateOpeningRandomState(target?.coreVersion ?? '', frozen)];
        if (issues.length) throw new OpeningRuleError(issues[0]!.code);
        assertDraftCurrent();
        const baseline = adapter.capture();
        preparing = baseline.target;
        const server = await checked(scope, () => adapter.readChat(scope, baseline.target));
        const fields = openingConflicts(server, baseline.target);
        if (fields.length) {
          throw new CreatorError('The initial message cannot be replaced safely. The opening was stopped.', undefined,
            `The initial message cannot be replaced safely. The opening was stopped. Changed fields: ${fields.join(', ')}. Check the chat and retry.`);
        }
        const variables = messageValues(baseline.message);
        if (!Object.hasOwn(variables, 'schema')) {
          throw new CreatorError('MVU variables for this opening are not initialized. Check MVU and the variable script before retrying.');
        }
        const mvu = await checked(scope, () => prepareOpeningMvu(variables, frozen,
          (candidate, commands) => adapter.validateMvu(scope, candidate, commands), scope.signal));
        const attemptId = uuidv4();
        const settingEntries = createOpeningSettingEntries(frozen);
        const settingText = settingEntries.map((entry) => entry.content).join('\n\n');
        const setupText = [settingText, frozen.opening.kind === 'generated' && frozen.opening.scene
          ? `【开局情景】\n${frozen.opening.scene}` : ''].filter(Boolean).join('\n\n');
        const pending = openingPendingSchema.parse({ layout: 'two-message', attemptId, target: baseline.target,
          baseline: { message: baseline.message, worldbookName: baseline.worldbookName }, values: frozen,
          firstText: frozen.opening.kind === 'fixed' ? frozen.opening.text : null,
          setupText, settingEntries, mvu, worldbookName: `道渊开局 · ${attemptId}` });
        await commit(scope, pending, step);
      });
    },
    resume: (): Promise<void> => single('opening resume', async (scope) => {
      if (!currentDraft?.pending) throw new CreatorError('The current chat has no pending opening.');
      await commit(scope, currentDraft.pending, currentDraft.step);
    }),
    retryWithNewWorldbook: (): Promise<void> => single('opening retry', async (scope) => {
      const old = currentDraft?.pending;
      if (!old) throw new CreatorError('The current chat has no pending opening.');
      const server = await checked(scope, () => adapter.readChat(scope, old.target));
      const fields = [...new Set([...openingConflicts(server, old.target), ...openingConflicts(adapter.capture(), old.target)])];
      if (fields.length) {
        throw new CreatorError('The original chat message changed. Continue verifying the same opening; the target worldbook cannot change.', undefined,
          `The original chat message changed. Continue verifying the same opening; the target worldbook cannot change. Changed fields: ${fields.join(', ')}.`);
      }
      const existing = await checked(scope, () => adapter.readWorldbook(scope, old.worldbookName));
      if (existing && hasOwnWorldbook(existing, old)) {
        throw new CreatorError('The target worldbook has an opening record. Choose Continue opening to keep the same opening content.');
      }
      const attemptId = uuidv4();
      const next = openingPendingSchema.parse({ ...old, attemptId, worldbookName: `道渊开局 · ${attemptId}` });
      await commit(scope, next, currentDraft?.step ?? 4);
    }),
    pending: () => currentDraft?.pending ? structuredClone(currentDraft.pending) : null,
    rawDraft: () => recovery?.raw() ?? store?.raw() ?? null,
    resetDraft: () => {
      assertCurrent();
      if (!recoveryLoaded) throw new CreatorError('Could not read opening recovery in this browser. Reload and retry.');
      if (currentDraft?.pending || recovery?.raw()) throw new CreatorError('An opening is pending. Continue submitting it and retain the recovery record.');
      store?.reset(); initialError = null; currentDraft = null;
    },
    reloadDraft: async () => {
      currentDraft = await loadDraft(); preGenerationMetadata = null; initialError = null;
      sticky.delete('storage-conflict');
      if (draftEpoch.ended && !session.ended) draftEpoch = session.child('draft epoch');
      return currentDraft;
    },
    legacyPresets: () => readLegacyOpeningPresets(adapter.sourceWindow.localStorage),
    rawLegacyPresets: () => adapter.sourceWindow.localStorage.getItem('daoyuanCharacterPresets'),
    /** Replays a kept invalidation or conflict first, so a late subscriber starts from the session's state. */
    subscribe: (listener: (event: HostEvent) => void) => {
      for (const event of [...sticky.values()]) listener(event);
      listeners.add(listener); return () => { listeners.delete(listener); };
    },
    dispose: () => { session.end('disposed'); listeners.clear(); },
  };
}
export type CharacterCreatorHost = Awaited<ReturnType<typeof createCharacterCreatorSession>>;
