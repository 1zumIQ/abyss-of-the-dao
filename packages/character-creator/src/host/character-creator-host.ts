import { v4 as uuidv4 } from 'uuid';
import type { TimerPort } from '@daoyuan/effect-kit/timer-port';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { OpeningRuleError, openingSchemaIssueCode } from '@daoyuan/domain/opening/issues';
import { openingDraftSchema, type OpeningDraft } from '@daoyuan/domain/opening/draft';
import { OPENING_CREATOR_GREETING, validateOpeningFirstText } from '@daoyuan/domain/opening/contracts';
import { validateCheckpointedOpeningStart, validateParsedOpeningStart } from '@daoyuan/rules/opening';
import * as z from 'zod';
import { validateOpeningRandomState } from '@daoyuan/card-data/opening';
import {
  OPENING_OWNERSHIP_KEY, OPENING_SETUP_KEY, OPENING_REPLY_KEY, jsonObjectSchema, openingCompletionCodec, openingMessageSchema, openingOwnershipCodec, openingWorldbookReceiptCodec,
  openingSetupReceiptCodec, openingReplyReceiptCodec,
  openingWorldbookName, openingPendingSchema, type OpeningChatDraft, type OpeningPending, type OpeningSinglePending, type OpeningTwoPending, type OpeningTarget,
} from '../persistence/contracts';
import {
  createHostOperationScope, readAbortReason, readHostFailureReason, readHostOperationEnding,
  waitForHostState, type HostOperationScope,
} from '@daoyuan/tavern-runtime/host-operations';
import { createOpeningDraftStore, OpeningStorageError, openingDraftKey, type OpeningDraftStore } from '../persistence/chat-draft';
import { createOpeningRecoveryStore } from '../persistence/opening-recovery';
import { CreatorError, type CreatorMessage } from '../i18n';
import { creatorFailureOf, creatorHostFailureReporter as reporter, describeCreatorError, isCreatorOutcome, recordCreatorFailureTrace, type CreatorFeedback } from '../diagnostics';
import { readLegacyOpeningPresets, readRawLegacyOpeningPresets } from '../persistence/legacy-presets';
import { prepareOpeningMvu } from './mvu-update';
import { createOpeningStatData, isUnstartedMvu } from './initial-state';
import { createOpeningSettingEntries } from './opening-setting';
import { convertLegacyOpeningSetting, convertLegacyOpeningWorldbook } from './legacy-worldbook';
import {
  createTavernOpeningAdapter, hasMvuReplyData, readMvuReplyEvidence, REPLY_CONFIRMATION_TIMEOUT_MS, messageValues, worldbookSchema,
  type OpeningCapture, type OpeningMessage, type OpeningMessages, type OpeningWorldbook, type TavernOpeningAdapter,
} from './tavern-adapter';

/** Keeps the cause of a best-effort step that failed beside an opening that goes on. */
function warnLocally(message: string, cause: unknown): void {
  console.warn(`[DaoYuan Character Creator] ${message}`, cause);
}

type StickyHostEvent = { type: 'target-changed' | 'storage-conflict'; message: CreatorMessage };
type HostEvent = StickyHostEvent | { type: 'progress'; message: CreatorMessage }
  | { type: 'pending-changed' } | { type: 'operation-state'; cancellable: boolean };
type OpeningRecovery = { pending: OpeningPending; step: number };
type ChatMetadata = OpeningCapture['metadata'];
/** `own`: what the page last held, which any later native save writes; finding it saved is no other window's edit. */
type MetadataBaseline = { memory: ChatMetadata; server: ChatMetadata; own?: ChatMetadata };
/** The metadata to save, and the page fields whose deletion it saves. */
type MetadataWrite = { metadata: ChatMetadata; removed: string[] };
/** `clean-up`: the server holds this attempt's verified opening; only the local recovery record remains. */
export type OpeningRecoveryAction = 'continue' | 'generate' | 'replace-worldbook' | 'clean-up';
// Allow one second for Tavern's Quick Reply debounce and one for the native save.
const QUICK_REPLY_SAVE_GRACE_MS = 2_000;

function openingConflicts(
  capture: Pick<OpeningCapture, 'target' | 'message'> & { messageCount?: number; reply?: OpeningMessage | null },
  target: OpeningTarget, pending?: OpeningPending,
): string[] {
  const fields: string[] = [];
  if (!canonicalJsonEquals(capture.target, target)) fields.push('/target');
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
    : ownCompletion && pending.layout === 'single-message' ? pending.firstText : OPENING_CREATOR_GREETING;
  // Match the creator Regex's substring semantics. Native MVU and display
  // scripts can add content around the opening without replacing it.
  if (!message.mes.includes(text)) fields.push('/message/mes');
  const swipe = message.swipes?.[target.swipeId];
  if (swipe !== undefined && !swipe.includes(text)) fields.push(`/message/swipes/${target.swipeId}`);
  if (message.extra?.[OPENING_OWNERSHIP_KEY] !== undefined && !ownCompletion) fields.push(`/message/extra/${OPENING_OWNERSHIP_KEY}`);
  if (message.extra?.[OPENING_SETUP_KEY] !== undefined && !setup) fields.push(`/message/extra/${OPENING_SETUP_KEY}`);
  return fields;
}

function requireInitial(capture: Pick<OpeningCapture, 'target' | 'message'> & { messageCount?: number }, legacy = false): void {
  const fields = openingConflicts(capture, capture.target);
  if (legacy && !isUnstartedMvu(messageValues(capture.message), capture.target.coreVersion)) fields.push('/message/variables');
  if (fields.length) {
    throw new CreatorError('Cannot confirm that this chat has not started. Preserve the current save and create a new chat.', undefined,
      `Cannot confirm that this chat has not started. Preserve the current save and create a new chat. Changed fields: ${fields.join(', ')}.`);
  }
}

/** Judges a recovered record its codec has decoded. Nothing is written for a record this refuses. */
function requireAdmittedPending({ values, target: { coreVersion }, firstText }: OpeningPending): void {
  const issues = [
    ...validateCheckpointedOpeningStart(values, coreVersion),
    ...validateOpeningRandomState(coreVersion, values),
    ...(firstText === null ? [] : validateOpeningFirstText(firstText, values.opening.kind)),
  ];
  if (issues.length) throw new CreatorError('The pending opening could not be verified. Preserve its original content and update the creator.');
}

function preserveActiveEjsFlag(message: OpeningMessage, memory: OpeningMessage, swipeId: number): void {
  if (Array.isArray(memory.is_ejs_processed) && memory.is_ejs_processed[swipeId] === true) {
    const flags = Array.isArray(message.is_ejs_processed) ? [...message.is_ejs_processed] : [];
    while (flags.length <= swipeId) flags.push(null);
    flags[swipeId] = true; message.is_ejs_processed = flags;
  }
}

/**
 * Writes floor zero's text and receipt where Tavern reads them: the message and
 * its active swipe. Tavern fills an absent or null swipe_info slot from the
 * message, receipt included, so only an existing slot is written.
 */
function writeFloorText(message: OpeningMessage, swipeId: number, text: string, extra: z.infer<typeof jsonObjectSchema>, dropDisplayText: boolean): void {
  const merged = (current: unknown) => {
    const next = { ...jsonObjectSchema.parse(current ?? {}), ...extra };
    if (dropDisplayText) delete next.display_text;
    return next;
  };
  message.mes = text;
  if (message.swipes) message.swipes[swipeId] = text;
  message.extra = merged(message.extra);
  if (Array.isArray(message.swipe_info) && message.swipe_info[swipeId] != null) {
    const active = jsonObjectSchema.parse(message.swipe_info[swipeId]);
    message.swipe_info[swipeId] = { ...active, extra: merged(active.extra) };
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
  const statData = pending.mvu?.statData ?? jsonObjectSchema.parse(createOpeningStatData(pending.values, pending.target.coreVersion));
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
  if (message.swipe_info !== undefined && message.swipe_info !== null) z.array(z.json()).parse(message.swipe_info);
  writeFloorText(message, swipeId, text, pending.layout === 'two-message'
    ? { [receiptKey]: receipt, type: 'narrator' } : { [receiptKey]: receipt }, pending.layout === 'two-message');
  message.variables ??= Array.from({ length: message.swipes?.length ?? swipeId + 1 }, () => ({}));
  if (Array.isArray(message.variables)) {
    while (message.variables.length <= swipeId) message.variables.push({});
    message.variables[swipeId] = data;
  } else message.variables[String(swipeId)] = data;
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
  return `<pre>${text}</pre>${unfinished ? `\n\n${OPENING_CREATOR_GREETING}` : ''}`;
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

/**
 * Whether the server copy shows this two-message attempt's verified completion.
 * The final save writes the completion beside the setup receipt, after the reply
 * is owned and processed by MVU; a save that kept the completion but lost any
 * of them still needs confirmation. Only later play, which adds messages, may
 * delete the reply or rewrite its text and marker.
 */
function hasVerifiedTwoCompletion(server: Pick<OpeningCapture, 'message' | 'reply' | 'messageCount'>, pending: OpeningTwoPending): boolean {
  return hasOwnCompletion(server.message, pending) && hasOwnSetup(server.message, pending)
    && (server.messageCount > 2 || (server.reply !== null && hasParsedReply(server.reply, pending)));
}

function hasParsedReply(message: OpeningMessage, pending: OpeningTwoPending): boolean {
  return hasOwnReply(message, pending) && hasMvuReplyData(message);
}

/**
 * A reply's swipes as Tavern shows them. Its `ensureSwipes` gives a reply
 * without a swipe list the singleton list of its text at swipe 0 before it
 * saves, swipes or continues it, so both forms are the same reply.
 */
function replySwipes(message: OpeningMessage): string[] | null {
  return message.swipes ?? ((message.swipe_id ?? 0) === 0 ? [message.mes] : null);
}

/** The text and active variables a player sees and continues from. */
function sameReplyContent(a: OpeningMessage, b: OpeningMessage): boolean {
  return a.mes === b.mes && (a.swipe_id ?? 0) === (b.swipe_id ?? 0) && canonicalJsonEquals(replySwipes(a), replySwipes(b))
    && canonicalJsonEquals(messageValues(a), messageValues(b));
}

/** The opening's messages in chat order. */
function openingFloors({ message, toolMessages, reply }: OpeningMessages): OpeningMessage[] {
  return [message, ...toolMessages, ...reply ? [reply] : []];
}

/** Whether both are one message, edited or not. Tavern dates every message but its own tool records. */
function isSameMessage(a: OpeningMessage, b: OpeningMessage | undefined): boolean {
  return b !== undefined && a.send_date === b.send_date && (a.send_date !== undefined || a.is_system === true)
    && a.is_user === b.is_user && (a.is_system ?? false) === (b.is_system ?? false);
}

function hasOwnWorldbook(book: OpeningWorldbook, pending: OpeningPending): boolean {
  return [book, ...Object.values(book.entries)].some((value, index) => {
    const extra = jsonObjectSchema.safeParse(value.extra);
    const receipt = (index === 0 ? openingWorldbookReceiptCodec : openingOwnershipCodec).safeDecode(extra.success ? extra.data[OPENING_OWNERSHIP_KEY] : undefined);
    return receipt.success && receipt.data.data.attemptId === pending.attemptId
      && receipt.data.data.avatar === pending.target.avatar && receipt.data.data.chatId === pending.target.chatId;
  });
}

/**
 * Keeps each field Opening does not own from the side that changed it since
 * `baseline`, a deletion included. A field neither side changed keeps the
 * saved value, or the page's when only the page has it, such as a field the
 * host initialized but has not saved yet. Without a baseline, saved values win.
 */
function mergeChatMetadata(memory: ChatMetadata, server: ChatMetadata, baseline: MetadataBaseline | null): ChatMetadata {
  const same = (a: ChatMetadata, b: ChatMetadata, key: string) => Object.hasOwn(a, key) === Object.hasOwn(b, key)
    && (!Object.hasOwn(a, key) || canonicalJsonEquals(a[key], b[key]));
  const merged: ChatMetadata = {};
  for (const key of new Set([...Object.keys(memory), ...Object.keys(server)])) {
    // The server checks saves against its own slug; `refuseSaves` replaces the page's.
    const source = key === 'integrity' && Object.hasOwn(server, key) ? server
      : baseline && !same(server, baseline.server, key) && !(baseline.own && same(server, baseline.own, key)) ? server
        : baseline && !same(memory, baseline.memory, key) ? memory
          : Object.hasOwn(server, key) ? server : memory;
    if (Object.hasOwn(source, key)) merged[key] = source[key]!;
  }
  return merged;
}

function originalChatConflicts(server: OpeningCapture, memory: OpeningCapture, target: OpeningTarget): string[] {
  return [...new Set([...openingConflicts(server, target), ...openingConflicts(memory, target)])];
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

export type CharacterCreatorSessionOptions = Readonly<{
  /**
   * The clock of every host deadline and wait in the session; tests pass
   * virtual timers. Defaults to the system's.
   */
  timers?: TimerPort;
}>;

/** Real entrypoint; the session also accepts a boundary adapter for contract tests. */
export function createCharacterCreatorHost(frameWindow: Window, options: CharacterCreatorSessionOptions = {}) {
  return createCharacterCreatorSession(createTavernOpeningAdapter(frameWindow), frameWindow, options);
}

export async function createCharacterCreatorSession(
  adapter: TavernOpeningAdapter, frameWindow: Window, { timers }: CharacterCreatorSessionOptions = {},
) {
  const listeners = new Set<(event: HostEvent) => void>();
  const clock = timers === undefined ? {} : { timers };
  // A chat change invalidates the session; pagehide and dispose end it.
  const session = createHostOperationScope({ operation: 'creator session', ...clock });
  // Another window's draft write supersedes the operations started from this one.
  let draftEpoch = session.child('draft epoch');
  // Invalidation and conflicts outlast their event, so a later subscriber sees them.
  const sticky = new Map<StickyHostEvent['type'], StickyHostEvent>();
  let store: OpeningDraftStore | null = null;
  let recovery: ReturnType<typeof createOpeningRecoveryStore> | null = null;
  let recoveryLoaded = false;
  let legacyPendingAttemptId: string | null = null;
  let target: OpeningTarget | null = null;
  let initialError: CreatorFeedback | null = null;
  let initialSaveError: CreatorFeedback | null = null;
  let initialDraft: OpeningChatDraft | null = null;
  let activeRecovery: OpeningRecovery | null = null;
  let activeOperation: { scope: HostOperationScope; cancellable: boolean } | null = null;
  let inFlight: Promise<void> | null = null;
  // Completed-opening upkeep runs in the background after the panel mounts.
  let maintaining: Promise<void> | null = null;
  // The attempt this frame verified on the server whose local cleanup failed.
  let verifiedAttempt: string | null = null;
  let preparing: OpeningTarget | OpeningTwoPending | null = null;
  // The page and saved metadata as this operation last saw them agree, so a
  // later difference shows which side changed a field Opening does not own.
  let metadataBaseline: MetadataBaseline | null = null;
  const emit = (event: HostEvent) => {
    if (event.type === 'target-changed' || event.type === 'storage-conflict') sticky.set(event.type, event);
    for (const listener of listeners) listener(event);
  };
  const setRecovery = (next: OpeningRecovery | null) => {
    activeRecovery = next;
    emit({ type: 'pending-changed' });
  };
  const setCancellable = (cancellable: boolean) => {
    if (!activeOperation || activeOperation.cancellable === cancellable) return;
    activeOperation.cancellable = cancellable;
    emit({ type: 'operation-state', cancellable });
  };
  try {
    target = adapter.identifyTarget();
    recovery = createOpeningRecoveryStore(adapter.sourceWindow, openingDraftKey(target));
  } catch (error) {
    initialError = creatorFailureOf(error, 'Could not read current chat messages. Save the chat, refresh, and retry.',
      { operation: 'load-draft', outcome: 'draft-unchanged', subject: { coreVersion: target?.coreVersion } });
  }
  const assertCurrent = (identify: () => OpeningTarget = adapter.identifyTarget) => {
    if (sticky.has('storage-conflict')) throw new CreatorError('Another window changed the draft. Reload to continue.');
    if (session.ended || !target || !canonicalJsonEquals(identify(), target)) {
      throw new CreatorError('The current chat changed or was modified. This opening was stopped. Changed fields: /target.');
    }
  };
  const isCurrent = () => {
    if (session.ended) return false;
    try { return !target || canonicalJsonEquals(adapter.identifyTarget(), target); }
    catch {
      // An unreadable chat is not the one this session opened.
      return false;
    }
  };
  adapter.chatChanged(session, () => {
    // A session that started without a target remounts once the chat may be readable.
    if (target && isCurrent()) return;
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
    activeRecovery = savedRecovery;
    recoveryLoaded = true;
    legacyPendingAttemptId = null;
    try {
      store ??= createOpeningDraftStore(adapter.sourceWindow.localStorage, target);
      const local = store.load();
      initialSaveError = null;
      legacyPendingAttemptId = local?.pending?.attemptId ?? null;
      if (!savedRecovery && local?.pending) activeRecovery = { pending: local.pending, step: local.step };
      if (!savedRecovery) return local;
    } catch (error) {
      if (!savedRecovery && store && !(error instanceof OpeningStorageError && error.code === 'unavailable')) throw error;
      initialSaveError = creatorFailureOf(error, 'The draft is not saved. Export a backup.',
        { operation: 'load-draft', outcome: 'draft-unchanged', subject: { coreVersion: target.coreVersion } });
    } finally { emit({ type: 'pending-changed' }); }
    return savedRecovery ? { ...savedRecovery, values: savedRecovery.pending.values } : null;
  };
  try { initialDraft = await loadDraft(); }
  catch (error) {
    initialError = creatorFailureOf(error, 'Could not read current chat messages. Save the chat, refresh, and retry.',
      { operation: 'load-draft', outcome: 'draft-unchanged', subject: { coreVersion: target?.coreVersion } });
  }

  /** Stops an ended opening, a changed chat, and a target that no longer matches what this opening prepared. */
  const assertActive = (scope: HostOperationScope, identify?: () => OpeningTarget) => {
    scope.throwIfEnded();
    try { assertCurrent(identify); }
    catch (error) {
      // A restored target can serve Resume. The operation that observed the loss has already failed.
      scope.fail(error);
      throw error;
    }
  };
  /** Returns the live opening messages it compared while preparing, identified once and without decoding metadata. */
  const check = (scope: HostOperationScope): OpeningMessages | null => {
    if (!preparing) { assertActive(scope); return null; }
    let live: ReturnType<TavernOpeningAdapter['liveOpening']> | undefined;
    assertActive(scope, () => (live = adapter.liveOpening()).target);
    const expectedTarget = 'layout' in preparing ? preparing.target : preparing;
    const pending = 'layout' in preparing ? preparing : undefined;
    const messages = live!.messages();
    const fields = openingConflicts(messages, expectedTarget, pending);
    if (fields.length) {
      throw new CreatorError('The chat changed while preparing the opening. This opening was stopped.', undefined,
        `The chat changed while preparing the opening. This opening was stopped. Changed fields: ${fields.join(', ')}. Check the current chat and retry.`);
    }
    return messages;
  };
  /** One host step: the opening must still hold before and after it. */
  const checked = async <T>(scope: HostOperationScope, run: () => Promise<T> | T): Promise<T> => {
    check(scope);
    const value = await run();
    check(scope); return value;
  };
  // Only reads, generation and MVU waits opt in. Writes run to settlement.
  const cancellableStep = async <T>(scope: HostOperationScope, read: () => Promise<T>): Promise<T> => {
    scope.throwIfEnded();
    setCancellable(true);
    try { return await checked(scope, read); }
    finally { setCancellable(false); }
  };
  const verifyStartingChat = async (scope: HostOperationScope, baseline: OpeningCapture) => {
    const readInitialChat = async () => {
      const server = await cancellableStep(scope, () => adapter.readChat(scope, baseline.target));
      const fields = openingConflicts(server, baseline.target);
      if (fields.length) {
        throw new CreatorError('The initial message cannot be replaced safely. The opening was stopped.', undefined,
          `The initial message cannot be replaced safely. The opening was stopped. Changed fields: ${fields.join(', ')}. Check the chat and retry.`);
      }
      return server;
    };
    const selected = baseline.metadata.quickReply;
    const initial = await readInitialChat();
    const saved = initial.metadata.quickReply;
    if (selected === undefined || saved === undefined || canonicalJsonEquals(selected, saved)) return initial;

    // Let Tavern persist its own selection. An unchanged server value cannot prove which copy is newer.
    const recheckAt = scope.timers.now() + QUICK_REPLY_SAVE_GRACE_MS;
    await cancellableStep(scope, () => waitForHostState(scope, { hostOperation: 'waitForQuickReplySave' }, () => {
      assertActive(scope);
      return scope.timers.now() >= recheckAt || undefined;
    }));
    const server = await readInitialChat();
    const confirmed = server.metadata.quickReply;
    const current = adapter.capture().metadata.quickReply;
    // The page and the saved chat now agree, so Tavern has saved this page's
    // selection, whether the one first seen or a later one. Disagreement keeps
    // both copies: neither can be proven newer.
    if (confirmed === undefined || current === undefined || !canonicalJsonEquals(confirmed, current)) {
      throw new CreatorError('The Quick Reply selection differs from the saved chat. Check the selection and try again.', undefined,
        'The Quick Reply selection could not be confirmed. Changed fields: /chatMetadata/quickReply.');
    }
    return server;
  };
  const assertDraftCurrent = () => {
    assertCurrent();
    try {
      if (store?.hasExternalChange()) throw new OpeningStorageError('conflict', 'Another window changed the draft. Reload to continue.');
    } catch (error) {
      if (!(error instanceof OpeningStorageError && error.code === 'unavailable') || legacyPendingAttemptId !== null) throw error;
    }
  };
  const saveRecovery = async (scope: HostOperationScope, next: OpeningRecovery) => {
    scope.throwIfEnded();
    assertDraftCurrent();
    await recovery!.save(next);
    if (activeRecovery !== next) setRecovery(next);
    scope.throwIfEnded();
    assertDraftCurrent();
  };
  /**
   * Runs one opening action as its own operation, so its failure reports once
   * with a trace. Expected endings reach the UI as the existing Creator messages.
   */
  const run = async (scope: HostOperationScope, work: (scope: HostOperationScope) => Promise<void>): Promise<void> => {
    activeOperation = { scope, cancellable: false };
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
      recordCreatorFailureTrace(failure, scope);
      if (failure instanceof OpeningStorageError && failure.code === 'conflict') reportStorageConflict();
      throw failure;
    } finally {
      setCancellable(false);
      activeOperation = null;
      preparing = null;
    }
  };
  // A different frame ran the action and may have advanced or cleared the checkpoint.
  // Its record stays when the checkpoint cannot be read again; the failed read is returned.
  const resyncAfterJoin = async (): Promise<OpeningStorageError | null> => {
    recoveryLoaded = false;
    let restored: OpeningRecovery | null;
    try { restored = await recovery!.load(); }
    catch (error) {
      if (!(error instanceof OpeningStorageError)) throw error;
      warnLocally('The opening recovery could not be read again after another panel’s opening:', error);
      return error;
    }
    recoveryLoaded = true;
    if (!restored) legacyPendingAttemptId = null;
    setRecovery(restored);
    return null;
  };
  /** One opening action per chat across every Tavern frame; writes it submitted keep the chat until they settle. */
  const single = (operation: string, work: (scope: HostOperationScope) => Promise<void>): Promise<void> => {
    if (!target || initialError) return Promise.reject(new CreatorError(initialError?.key ?? 'Cannot start without a reliable chat identity.', initialError?.params));
    // Background upkeep is not the player's action: one started meanwhile runs after it instead of joining it.
    if (maintaining && inFlight === maintaining) {
      const next = () => single(operation, work);
      return maintaining.then(next, next);
    }
    if (inFlight) return inFlight;
    const scope = createHostOperationScope({ operation, reporter, signal: draftEpoch.signal, ...clock });
    let ran = false;
    const result = adapter.exclusive(scope, openingDraftKey(target), () => {
      ran = true;
      return run(scope, work);
    });
    let settled = false;
    const completion = (async () => {
      let unread: OpeningStorageError | null = null;
      try {
        await result;
        settled = true;
        if (!ran) unread = await resyncAfterJoin();
      } catch (error) {
        settled = true;
        if (!ran && readHostFailureReason(error) !== 'host-operation-timeout') await resyncAfterJoin();
        throw error;
      } finally {
        inFlight = null;
      }
      // The other panel finished, but whether it cleared this pending record is unknown.
      if (unread !== null && activeRecovery) throw unread;
    })();
    inFlight = completion;
    if (scope.ended && !draftEpoch.ended) {
      // Wait for an already-rejected write fence (even cross-realm) to settle before announcing a join.
      void Promise.resolve().then(() => Promise.resolve()).then(() => {
        if (settled) return;
        emit({ type: 'operation-state', cancellable: false });
        emit({ type: 'progress', message: { key: 'Another creator panel is already running this opening. Wait for it to finish or stop it there.' } });
      });
    }
    return completion;
  };
  const requireBaseline = (pending: OpeningPending, capture: OpeningCapture) => {
    const fields = openingConflicts(capture, pending.target, pending);
    // A page closed during generation can leave Tavern's partial reply behind, without this opening's receipt.
    if (fields.length === 1 && fields[0] === '/messageCount' && pending.layout === 'two-message' && pending.firstText === null
      && hasOwnSetup(capture.message, pending) && capture.reply && !capture.reply.is_user && !hasOwnReply(capture.reply, pending)) {
      throw new CreatorError('Floor one holds a reply that did not finish. Delete that message, then continue the opening.');
    }
    if (fields.length) {
      throw new CreatorError('The target chat message was changed externally. Preserve the current record and investigate.', undefined,
        `The target chat message was changed externally. Preserve the current record and investigate. Changed fields: ${fields.join(', ')}.`);
    }
  };
  // Best-effort migration is limited to the exact book referenced by this chat.
  // Deleted, unfamiliar or unavailable books must not block opening/recovery.
  const maintainBook = async (scope: HostOperationScope, name: string) => {
    try { await checked(scope, () => adapter.unbindOpeningWorldbook(scope, name, () => assertActive(scope))); }
    catch (error) {
      assertActive(scope);
      warnLocally('Opening guide unlinking did not complete. It will retry on recovery:', error);
    }
    try {
      const actual = await checked(scope, () => adapter.readWorldbook(scope, name));
      if (!actual) return;
      const result = convertLegacyOpeningWorldbook(actual);
      if (!result.converted) return;
      await checked(scope, () => adapter.writeWorldbook(scope, name, result.worldbook));
      const saved = await checked(scope, () => adapter.readWorldbook(scope, name));
      if (!canonicalJsonEquals(saved, result.worldbook)) throw new CreatorError('The opening worldbook could not be confirmed.');
    } catch (error) {
      // Keep the old book usable; conversion is not a submission gate.
      assertActive(scope);
      warnLocally('The legacy opening guide was not converted. It will retry on recovery:', error);
    }
  };
  const clearLegacyPending = (pending: OpeningPending): void => {
    let local: OpeningChatDraft | null;
    try {
      store ??= createOpeningDraftStore(adapter.sourceWindow.localStorage, pending.target);
      local = store.load();
    } catch (error) {
      if (legacyPendingAttemptId === pending.attemptId) throw error;
      return;
    }
    legacyPendingAttemptId = local?.pending?.attemptId ?? null;
    if (local?.pending?.attemptId !== pending.attemptId) return;
    store.save({ values: local.values, step: local.step, pending: null });
    legacyPendingAttemptId = null;
  };
  /**
   * Runs once the server copy is verified. A local cleanup failure cannot undo
   * that save: it keeps the checkpoint, whose Continue repeats only this cleanup.
   */
  const finish = async (scope: HostOperationScope, pending: OpeningPending, { reload = true } = {}) => {
    let cleanup: unknown = null;
    try {
      assertDraftCurrent();
      // A matching legacy record must be cleared before deleting its checkpoint.
      clearLegacyPending(pending);
      await recovery!.clear();
      setRecovery(null);
    } catch (error) {
      // An ended opening, a changed chat or a reported draft conflict still stops it.
      assertActive(scope);
      cleanup = error;
    }
    metadataBaseline = null;
    preparing = null;
    try { adapter.notifySkippedMvu(pending.mvu?.skipped ?? [], pending.layout); }
    catch (error) { warnLocally('The opening was saved, but the notice of its fields missing from MVU could not be shown:', error); }
    if (cleanup !== null) {
      verifiedAttempt = pending.attemptId;
      warnLocally('The opening was saved, but its local recovery record was kept:', cleanup);
      // Keep this panel, and its Continue, instead of refreshing it away.
      emit({ type: 'progress', message: { key: 'Opening saved. This browser kept its local recovery record. Clean it up below, then refresh the chat.' } });
      // A newer draft in another window keeps its pending record; this frame must reload it first.
      if (cleanup instanceof OpeningStorageError && cleanup.code === 'conflict') reportStorageConflict();
      return;
    }
    emit({ type: 'progress', message: { key: reload ? 'Opening saved. Refreshing chat.' : 'Opening saved. Recovery records were cleaned up.' } });
    if (!reload) return;
    try { await checked(scope, () => adapter.reload(scope)); }
    catch (error) {
      // Tavern's own reload ends the session.
      if (session.ended) return;
      warnLocally('The opening was saved, but Tavern did not reload the chat:', error);
      emit({ type: 'progress', message: { key: 'Opening saved. Refresh chat to see the first turn.' } });
    }
  };
  // Historical openings may identify their book by the chat binding.
  const acceptsWorldbook = (book: OpeningWorldbook, pending: OpeningPending, server: OpeningCapture, memory?: OpeningCapture) =>
    hasOwnWorldbook(book, pending) || server.worldbookName === pending.worldbookName
      || (memory ?? adapter.capture()).worldbookName === pending.worldbookName;
  const prepareWorldbook = async (scope: HostOperationScope, pending: OpeningPending, server: OpeningCapture): Promise<void> => {
    let actual = await cancellableStep(scope, () => adapter.readWorldbook(scope, pending.worldbookName));
    emit({ type: 'progress', message: { key: 'Saving the opening guide worldbook.' } });
    if (!actual) {
      const desired = createOwnedWorldbook(pending);
      await checked(scope, () => adapter.createEmptyWorldbook(scope, pending.worldbookName));
      // Creation and content persistence are two distinct writes. An interruption
      // here leaves an unowned object; retries must select a new attempt/name.
      await checked(scope, () => adapter.writeWorldbook(scope, pending.worldbookName, desired));
      actual = await cancellableStep(scope, () => adapter.readWorldbook(scope, pending.worldbookName));
    }
    if (!actual || !acceptsWorldbook(actual, pending, server)) {
      throw new CreatorError('The opening worldbook could not be confirmed.');
    }
  };
  /**
   * Saves a two-message opening's reference guide. Floor zero shows the same
   * full settings and the model prompt uses them directly, so a guide that
   * cannot be read, created or confirmed never blocks the playable turn; the
   * player is told once the opening is saved. An ending still stops the
   * opening, and an existing book that is not this attempt's is never written.
   * `beforeWrite` runs before the first write, outside this best effort.
   */
  const saveGuide = async (
    scope: HostOperationScope, pending: OpeningTwoPending, server: OpeningCapture, beforeWrite: () => Promise<void>,
  ): Promise<boolean> => {
    const skip = (error: unknown) => {
      assertActive(scope);
      warnLocally('The opening guide worldbook was not saved; floor zero keeps the full settings:', error);
      return false;
    };
    let actual: OpeningWorldbook | null;
    try { actual = await cancellableStep(scope, () => adapter.readWorldbook(scope, pending.worldbookName)); }
    catch (error) { return skip(error); }
    if (actual) return acceptsWorldbook(actual, pending, server) || skip(new CreatorError('The opening worldbook could not be confirmed.'));
    await beforeWrite();
    emit({ type: 'progress', message: { key: 'Saving the opening guide worldbook.' } });
    try {
      await checked(scope, () => adapter.createEmptyWorldbook(scope, pending.worldbookName));
      await checked(scope, () => adapter.writeWorldbook(scope, pending.worldbookName, createOwnedWorldbook(pending)));
      actual = await cancellableStep(scope, () => adapter.readWorldbook(scope, pending.worldbookName));
    } catch (error) { return skip(error); }
    return (actual !== null && acceptsWorldbook(actual, pending, server)) || skip(new CreatorError('The opening worldbook could not be confirmed.'));
  };
  const mergeMetadata = (memory: OpeningCapture, server: OpeningCapture, pending: OpeningPending): MetadataWrite => {
    const metadata = mergeChatMetadata(memory.metadata, server.metadata, metadataBaseline);
    if (metadata.world_info === pending.worldbookName) delete metadata.world_info;
    return { metadata, removed: Object.keys(memory.metadata).filter((key) => !Object.hasOwn(metadata, key)) };
  };
  // A rejected native write can already have taken effect. Its receipt decides
  // whether to continue; keep the write error when confirmation also fails.
  const confirmWrite = async <T>(scope: HostOperationScope, write: () => Promise<void>, confirm: () => T | Promise<T>): Promise<T> => {
    try { await write(); }
    catch (writeError) {
      assertActive(scope);
      try { return await confirm(); }
      catch (readError) {
        assertActive(scope);
        if (readError instanceof CreatorError && readError.cause === undefined) {
          readError.cause = writeError;
          throw readError;
        }
        throw new CreatorError('The saved result still needs confirmation.', undefined,
          `The opening write failed: ${describeCreatorError(writeError)}. Its result could not be read back.`, {
            cause: new AggregateError([writeError, readError], 'The write and its confirmation both failed.', { cause: readError }),
          });
      }
    }
    return confirm();
  };
  const saveOpeningMessage = (
    scope: HostOperationScope, pending: OpeningPending, message: OpeningMessage, { metadata, removed }: MetadataWrite,
    verify: (server: OpeningCapture) => void,
  ) => confirmWrite(scope, async () => {
    await checked(scope, () => adapter.setMessage(pending.target, message));
    await checked(scope, () => adapter.saveChat(scope, metadata, removed));
  }, async () => {
    const server = await checked(scope, () => adapter.readChat(scope, pending.target));
    verify(server);
    return server;
  });
  const commitSingle = async (scope: HostOperationScope, pending: OpeningSinglePending) => {
    preparing = null;
    let server = await cancellableStep(scope, () => adapter.readChat(scope, pending.target));
    // The marker was saved together with this attempt's first turn and MVU.
    // Once present in the persisted target, never initialize it again: native
    // MVU may already have added its status bar or changed that message's state.
    if (hasOwnCompletion(server.message, pending)) {
      await maintainBook(scope, pending.worldbookName);
      await finish(scope, pending, { reload: false }); return;
    }
    requireBaseline(pending, server);
    if (pending.mvu === null) requireInitial({ target: pending.target, message: pending.baseline.message }, true);
    requireAdmittedPending(pending);
    try { metadataBaseline = { memory: adapter.capture().metadata, server: server.metadata }; }
    catch {
      // Legacy recovery can still use saved metadata. The required capture follows the guide read.
      metadataBaseline = null;
    }
    await prepareWorldbook(scope, pending, server);
    // The book is reference material; never bind or activate it automatically.
    // Recheck the server after book I/O before replacing the initial message.
    server = await cancellableStep(scope, () => adapter.readChat(scope, pending.target));
    if (hasOwnCompletion(server.message, pending)) { await finish(scope, pending, { reload: false }); return; }
    requireBaseline(pending, server);
    const memory = adapter.capture();
    requireBaseline(pending, memory);
    const message = createCommittedMessage(pending, server.message, memory.message);
    const metadata = mergeMetadata(memory, server, pending);
    emit({ type: 'progress', message: { key: 'Saving the first turn and verifying the server result.' } });
    await saveOpeningMessage(scope, pending, message, metadata, (saved) => {
      if (hasOwnCompletion(saved.message, pending)) return;
      const fields = [...new Set([`/message/extra/${OPENING_OWNERSHIP_KEY}`, ...openingConflicts(saved, pending.target, pending)])];
      throw new CreatorError('The saved result still needs confirmation.', undefined,
        `The saved result still needs confirmation. Changed fields: ${fields.join(', ')}. Opening settings are preserved. Continue submitting the same first turn.`);
    });
    await maintainBook(scope, pending.worldbookName);
    await finish(scope, pending);
  };

  /**
   * `fresh` is the chat a new Start has just verified, with values it has just
   * validated. Such an attempt is checkpointed only before its first write, so
   * stopping it earlier leaves the draft editable and the chat untouched.
   */
  const commitTwo = async (scope: HostOperationScope, pending: OpeningTwoPending, step: number, fresh?: OpeningCapture) => {
    preparing = null;
    let checkpointed = fresh === undefined;
    const checkpoint = async () => {
      if (checkpointed) return;
      await saveRecovery(scope, { pending, step });
      checkpointed = true;
    };
    // Start's own read is the current server copy: nothing has been written since.
    let server = fresh ?? await cancellableStep(scope, () => adapter.readChat(scope, pending.target));
    if (pending.attemptId === verifiedAttempt) {
      // This page verified the save, so the player may since have edited or deleted the reply:
      // cleanup only clears the local record and never writes the chat.
      const fields = [
        ...(hasOwnCompletion(server.message, pending) ? [] : [`/message/extra/${OPENING_OWNERSHIP_KEY}`]),
        ...(hasOwnSetup(server.message, pending) ? [] : [`/message/extra/${OPENING_SETUP_KEY}`]),
      ];
      if (fields.length) {
        throw new CreatorError('The target chat message was changed externally. Preserve the current record and investigate.', undefined,
          `The target chat message was changed externally. Preserve the current record and investigate. Changed fields: ${fields.join(', ')}.`);
      }
      await finish(scope, pending, { reload: false });
      return;
    }
    // Two-message openings never bind or convert their guide, so they need no guide maintenance.
    if (hasVerifiedTwoCompletion(server, pending)) { await finish(scope, pending, { reload: false }); return; }
    // Start validated its own values; a recovered record is untrusted input.
    if (!fresh) requireAdmittedPending(pending);
    const captureBaseline = (server: OpeningCapture) => {
      requireBaseline(pending, server);
      const memory = adapter.capture();
      metadataBaseline ??= { memory: memory.metadata, server: server.metadata };
      // A stale frame can already have this attempt's reply even though its
      // floor zero still shows the original opening. Validate both before repair.
      const setupSaved = hasOwnSetup(server.message, pending);
      const staleSetupWithReply = setupSaved && !hasOwnSetup(memory.message, pending)
        && memory.messageCount === 2 && memory.reply && hasOwnReply(memory.reply, pending);
      requireBaseline(pending, staleSetupWithReply ? { ...memory, messageCount: 1, reply: null } : memory);
      return { memory, setupSaved };
    };
    let { memory, setupSaved } = captureBaseline(server);
    let guideSaved = true;
    // A saved floor zero proves the guide stage finished. Only book I/O needs a fresh chat read.
    if (!setupSaved) {
      guideSaved = await saveGuide(scope, pending, server, checkpoint);
      server = await cancellableStep(scope, () => adapter.readChat(scope, pending.target));
      ({ memory, setupSaved } = captureBaseline(server));
    }
    if (!setupSaved) {
      await checkpoint();
      preparing = pending;
      // A previous save may have changed only memory. Reuse the same frozen setup.
      emit({ type: 'progress', message: { key: 'Saving floor zero opening setup.' } });
      const message = createCommittedMessage(pending, server.message, memory.message);
      const metadata = mergeMetadata(memory, server, pending);
      server = await saveOpeningMessage(scope, pending, message, metadata, (saved) => {
        if (!hasOwnSetup(saved.message, pending)) throw new CreatorError('The saved result still needs confirmation.');
      });
      metadataBaseline = { memory: adapter.capture().metadata, server: server.metadata };
      // Tell the player now: the guide is not retried, and generation can still interrupt this opening.
      if (!guideSaved) {
        try { adapter.notifyGuideNotSaved(); }
        catch (error) { warnLocally('The notice that floor zero was saved without its guide worldbook could not be shown:', error); }
      }
    } else if (!hasOwnSetup(memory.message, pending)) {
      await checkpoint();
      const synced = structuredClone(server.message);
      preserveActiveEjsFlag(synced, memory.message, pending.target.swipeId);
      await checked(scope, () => adapter.setMessage(pending.target, synced));
      // Stale floor-zero memory can also hold an outdated chat worldbook binding.
      const syncedMetadata = mergeMetadata(memory, server, pending);
      if (!Object.hasOwn(server.metadata, 'world_info')) delete syncedMetadata.metadata.world_info;
      adapter.setMetadata(syncedMetadata.metadata, syncedMetadata.removed);
      memory = adapter.capture();
      requireBaseline(pending, memory);
      metadataBaseline = { memory: memory.metadata, server: server.metadata };
    }
    await checkpoint();
    preparing = pending;
    // MVU listens for the reply only once it has initialized, which a page reload restarts.
    const waitForMvu = async () => {
      try { await cancellableStep(scope, () => adapter.waitForMvu(scope, () => assertActive(scope))); }
      catch (error) {
        if (readHostFailureReason(error) !== 'host-operation-timeout') throw error;
        throw new CreatorError('MVU variables for this opening are not initialized. Check MVU and the variable script before retrying.', undefined, undefined, { cause: error });
      }
    };
    const extra = { [OPENING_REPLY_KEY]: openingReplyReceiptCodec.encode({ attemptId: pending.attemptId, worldbookName: pending.worldbookName }) };
    // A page behind the saved chat must not pay for a second reply.
    const requirePageReply = (page: OpeningCapture, saved: OpeningCapture) => {
      if (!page.reply && saved.reply) throw new CreatorError('The current chat changed or was modified. This opening was stopped. Changed fields: /target.');
    };
    requirePageReply(memory, server);
    // Tavern's own saves of the reply write the page's whole chat, so take over what
    // another window saved while the model wrote. Refuse them when that window changed
    // the opening, or when the saved chat cannot be read.
    let refusal: unknown;
    /** The opening's messages as this page last read and last held them. */
    let known: OpeningMessage[][] = [openingFloors(memory)];
    /** Takes over what another window changed in the messages before the reply. */
    const adoptSavedMessages = async (page: OpeningCapture, saved: OpeningCapture) => {
      const live = openingFloors(page);
      for (const [index, message] of openingFloors(saved).slice(0, page.toolMessages.length + 1).entries()) {
        // A message this page has only just written has no other version yet.
        const versions = known.flatMap((floors) => floors[index] ?? []);
        if (!versions.length || (index > 0 && !isSameMessage(message, live[index]))) continue;
        if ([...versions, live[index]!].some((version) => canonicalJsonEquals(message, version))) continue;
        const adopted = structuredClone(message);
        if (index === 0) preserveActiveEjsFlag(adopted, page.message, pending.target.swipeId);
        await adapter.setMessage({ messageId: index }, adopted);
      }
    };
    // A save writes the page's whole chat. A processed reply already saved with
    // other content is newer than this page, so keep it and recovery.
    const requireSavedReply = (page: OpeningMessage, saved: OpeningMessage | null) => {
      if (!saved || !hasParsedReply(saved, pending) || sameReplyContent(saved, page)) return;
      throw new CreatorError('The saved first turn changed in another window. Refresh the chat, then continue the opening.', undefined,
        'The saved first turn changed in another window. Refresh the chat, then continue the opening. Changed fields: /reply.');
    };
    const takeOverSavedChat = async () => {
      // Independent of Stop: Tavern can still save the reply it is stopping.
      const reading = createHostOperationScope({ operation: 'opening reply save', ...clock });
      const read = () => adapter.readChat(reading, pending.target);
      // One failed read must not cost the player a reply they paid for.
      const [result] = await Promise.allSettled([read().catch(read)]);
      const page = adapter.capture();
      // The player opened another chat meanwhile; it is not this opening's to change.
      if (!canonicalJsonEquals(page.target, pending.target)) return;
      try {
        if (result.status === 'rejected') throw result.reason;
        const { value: saved } = result;
        // A save during the turn can already hold messages of this very turn.
        const live = openingFloors(page);
        const own = saved.messageCount <= 2 && openingFloors(saved).every((message, index) => index === 0 || isSameMessage(message, live[index]));
        const other = own ? { ...saved, reply: null, messageCount: 1 } : { ...saved, messageCount: Math.max(2, saved.messageCount) };
        requireBaseline(pending, other);
        requirePageReply({ ...page, reply: null }, other);
        if (page.reply && saved.toolMessages.length === page.toolMessages.length) requireSavedReply(page.reply, saved.reply);
      } catch (error) {
        adapter.refuseSaves();
        throw error;
      }
      const { value: saved } = result;
      await adoptSavedMessages(page, saved);
      const { metadata, removed } = mergeMetadata(page, saved, pending);
      if (!canonicalJsonEquals(metadata, page.metadata)) adapter.setMetadata(metadata, removed);
      const current = adapter.capture();
      known = [openingFloors(saved), openingFloors(current)];
      metadataBaseline = { memory: saved.metadata, server: saved.metadata, own: current.metadata };
    };
    const beforeReplySave = async () => {
      try { await takeOverSavedChat(); }
      catch (error) {
        refusal = error;
        throw new Error('The saved chat does not accept this reply', { cause: error });
      }
    };
    // Tavern saves a generated reply with its receipt, so an owned reply is a finished one.
    // Only checkpoints from before native generation hold its text instead.
    if (pending.firstText === null && !memory.reply) {
      emit({ type: 'progress', message: { key: 'Preparing the first story turn.' } });
      await waitForMvu();
      // A page that was already behind the saved chat takes it over too.
      known = [openingFloors(adapter.capture())];
      try {
        await cancellableStep(scope, () => adapter.generateReply(scope, pending.setupText, extra, (text) => {
          const [issue] = validateOpeningFirstText(text, 'generated');
          if (issue === 'openingTextEmpty') throw new Error('Tavern returned an empty generated opening');
          if (issue) throw new OpeningRuleError(issue);
        }, beforeReplySave));
      } catch (error) {
        assertActive(scope);
        throw refusal ?? error;
      }
    }
    preparing = pending;
    // Only native message creation emits the receive event that MVU owns. Never
    // recreate or replay it when an interrupted request already left this reply.
    memory = adapter.capture();
    requireBaseline(pending, memory);
    if (!memory.reply) {
      const { firstText } = pending;
      if (firstText === null) throw new CreatorError('The saved result still needs confirmation.');
      emit({ type: 'progress', message: { key: 'Adding the first turn to the chat.' } });
      await waitForMvu();
      await confirmWrite(scope, () => checked(scope, () => adapter.appendReply(scope, firstText, extra)), () => {
        const current = adapter.capture();
        requireBaseline(pending, current);
        if (!current.reply) throw new CreatorError('The saved result still needs confirmation.');
      });
    }
    const requireMvuReply = (current: OpeningCapture, cause?: unknown) => {
      requireBaseline(pending, current);
      if (current.reply && hasParsedReply(current.reply, pending)) return;
      // Variables without MVU's marker can be inherited or copied, so they never
      // prove processing. Say which evidence is missing and how to supply it.
      const evidence = current.reply ? readMvuReplyEvidence(current.reply) : { marker: false, variables: false };
      const missing = [...evidence.marker ? [] : ['/reply/mes (<StatusPlaceHolderImpl/>)'], ...evidence.variables ? [] : ['/reply/variables (stat_data, schema)']];
      throw new CreatorError(evidence.variables
        ? 'The opening reply has MVU variables but no MVU status marker, so its processing cannot be confirmed. Reprocess the first turn’s variables with MVU, then continue the opening.'
        : 'The opening reply was added. Continue the opening later to check whether MVU has finished processing it.', undefined,
      `MVU processing of the opening reply is not confirmed. Missing evidence: ${missing.join(', ')}.`, { cause });
    };
    try {
      // A throttled MESSAGE_RECEIVED can finish after native reply creation.
      // Probe only its result; verify the full live chat before saving below.
      emit({ type: 'progress', message: { key: 'Waiting for MVU to process the first turn.' } });
      await cancellableStep(scope, () => waitForHostState(scope, { hostOperation: 'waitForMvuReply', timeoutMs: REPLY_CONFIRMATION_TIMEOUT_MS },
        () => {
          assertActive(scope);
          return adapter.mvuReplyReady() || undefined;
        }));
    } catch (error) {
      assertActive(scope);
      if (readHostFailureReason(error) !== 'host-operation-timeout') throw error;
      requireMvuReply(adapter.capture(), error);
    }
    server = await cancellableStep(scope, () => adapter.readChat(scope, pending.target));
    requireBaseline(pending, server);
    memory = adapter.capture();
    requireMvuReply(memory);
    requireSavedReply(memory.reply!, server.reply);
    await adoptSavedMessages(memory, server);
    // Native MVU owns floor one's variables. Finalization changes only the setup
    // text/receipt and saves the current chat; it never restores that reply's data.
    const message = structuredClone(server.message);
    preserveActiveEjsFlag(message, memory.message, pending.target.swipeId);
    writeFloorText(message, pending.target.swipeId, setupDisplayText(pending), { [OPENING_OWNERSHIP_KEY]: openingCompletionCodec.encode({
      attemptId: pending.attemptId, worldbookName: pending.worldbookName, layout: pending.layout,
    }) }, true);
    const metadata = mergeMetadata(memory, server, pending);
    preparing = null;
    emit({ type: 'progress', message: { key: 'Saving the final opening state.' } });
    await saveOpeningMessage(scope, pending, message, metadata, (saved) => {
      const fields: string[] = [];
      if (!hasOwnSetup(saved.message, pending)) fields.push(`/message/extra/${OPENING_SETUP_KEY}`);
      if (!hasOwnCompletion(saved.message, pending)) fields.push(`/message/extra/${OPENING_OWNERSHIP_KEY}`);
      if (saved.messageCount !== 2) fields.push('/messageCount');
      if (!saved.reply || !hasParsedReply(saved.reply, pending)) {
        const evidence = saved.reply && hasOwnReply(saved.reply, pending) ? readMvuReplyEvidence(saved.reply) : null;
        fields.push(...!evidence ? ['/reply'] : [...evidence.marker ? [] : ['/reply/mes'], ...evidence.variables ? [] : ['/reply/variables']]);
      }
      if (!fields.length) fields.push(...openingConflicts(saved, pending.target, pending));
      if (fields.length) {
        throw new CreatorError('The saved result still needs confirmation.', undefined,
          `The saved result still needs confirmation. Changed fields: ${fields.join(', ')}.`);
      }
    });
    await finish(scope, pending);
  };
  const commit = async (scope: HostOperationScope, next: OpeningRecovery) => {
    const { pending, step } = next;
    if (!canonicalJsonEquals(pending.target, target)) throw new CreatorError('The pending record belongs to another chat. Preserve its original content for investigation.');
    await saveRecovery(scope, next);
    await (pending.layout === 'two-message' ? commitTwo(scope, pending, step) : commitSingle(scope, pending));
  };

  return {
    target, initialDraft, initialError, get initialSaveError() { return initialSaveError; },
    cancel(): boolean {
      if (!activeOperation?.cancellable || activeOperation.scope.ended) return false;
      const { scope } = activeOperation;
      setCancellable(false);
      scope.end('cancelled');
      return true;
    },
    /**
     * Best-effort upkeep of a completed opening before the UI mounts. It never
     * rejects: the session keeps any invalidation or conflict it waited through.
     */
    maintainCompletedOpening: async (): Promise<void> => {
      try {
        if (!target || initialError || activeRecovery) return;
        const completion = adapter.completedOpening();
        // Only historical single-message openings bound or wrote legacy guides.
        // A two-message guide is written converted and never bound, so a binding is the player's.
        if (!completion || completion.layout !== 'single-message' || completion.worldbookName !== openingWorldbookName(completion.attemptId)) return;
        if (inFlight) return;
        maintaining = single('completed opening maintenance', (scope) => maintainBook(scope, completion.worldbookName));
        await maintaining;
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The operation's scope already reported a defect; maintenance is best-effort and recovery retries it.
      } catch {} finally { maintaining = null; }
    },
    /** Whether this session still serves the frame's current chat. */
    isCurrent,
    saveDraft(values: OpeningDraft, step: number): void {
      if (activeRecovery) throw new CreatorError('An opening is pending. Complete the same first turn first.');
      assertCurrent();
      if (!store || initialError) throw new CreatorError(initialError?.key ?? initialSaveError?.key ?? 'Cannot save without a reliable chat identity.');
      // Start applies the fixed-opening format rules; the draft keeps the edits that break them until corrected.
      store.save({ values, step, pending: null });
    },
    start(values: OpeningDraft, step: number): Promise<void> {
      return single('opening start', async (scope) => {
        metadataBaseline = null;
        if (activeRecovery) return commit(scope, activeRecovery);
        // A saved draft may keep a first turn that breaks the format rules; Start refuses it as a rule.
        const parsed = openingDraftSchema.safeParse(values);
        if (!parsed.success) throw new OpeningRuleError(openingSchemaIssueCode(parsed.error.issues[0]!));
        const frozen = parsed.data;
        const issues = [...validateParsedOpeningStart(frozen, target?.coreVersion), ...validateOpeningRandomState(target?.coreVersion ?? '', frozen)];
        if (issues.length) throw new OpeningRuleError(issues[0]!.code);
        assertDraftCurrent();
        const baseline = adapter.capture();
        preparing = baseline.target;
        const server = await verifyStartingChat(scope, baseline);
        // A page edit during the first read is newer than the saved chat.
        metadataBaseline = { memory: baseline.metadata, server: server.metadata };
        // MVU can initialize or update floor zero while the chat is read. The
        // check confirms the same chat, swipe and original opening on the page
        // and returns its current message, whose variables Start then uses.
        const initial = check(scope)!.message;
        const variables = messageValues(initial);
        if (!Object.hasOwn(variables, 'schema')) {
          throw new CreatorError('MVU variables for this opening are not initialized. Check MVU and the variable script before retrying.');
        }
        const mvu = await cancellableStep(scope, () => prepareOpeningMvu(variables, frozen,
          (candidate, commands) => adapter.validateMvu(scope, candidate, commands), scope.signal, baseline.target.coreVersion));
        const attemptId = uuidv4();
        const settingEntries = createOpeningSettingEntries(frozen, baseline.target.coreVersion);
        const settingText = settingEntries.map((entry) => entry.content).join('\n\n');
        const setupText = [settingText, frozen.opening.kind === 'generated' && frozen.opening.scene
          ? `【开局情景】\n${frozen.opening.scene}` : ''].filter(Boolean).join('\n\n');
        const pending = openingPendingSchema.parse({ layout: 'two-message', attemptId, target: baseline.target,
          baseline: { message: initial, worldbookName: baseline.worldbookName }, values: frozen,
          firstText: frozen.opening.kind === 'fixed' ? frozen.opening.text : null,
          setupText, settingEntries, mvu, worldbookName: openingWorldbookName(attemptId) });
        if (pending.layout !== 'two-message') throw new TypeError('Start creates only two-message openings.');
        await commitTwo(scope, pending, step, server);
      });
    },
    resume: (): Promise<void> => single('opening resume', async (scope) => {
      if (!activeRecovery) throw new CreatorError('The current chat has no pending opening.');
      metadataBaseline = null;
      await commit(scope, activeRecovery);
    }),
    // The UI can offer Continue immediately. Use the recorded chat and book to
    // refine the action after a reload, without persisting a second checkpoint.
    inspectRecoveryAction: async (): Promise<OpeningRecoveryAction> => {
      const pending = activeRecovery?.pending;
      if (!pending || !canonicalJsonEquals(pending.target, target)) return 'continue';
      if (pending.attemptId === verifiedAttempt) return 'clean-up';
      const server = await adapter.readChat(session, pending.target);
      if (pending.layout === 'two-message' ? hasVerifiedTwoCompletion(server, pending) : hasOwnCompletion(server.message, pending)) {
        // Remember the verification, so the offered cleanup stays read-only after later edits.
        if (activeRecovery?.pending === pending) verifiedAttempt = pending.attemptId;
        return 'clean-up';
      }
      const memory = adapter.capture();
      if (pending.layout === 'two-message' && pending.firstText === null && hasOwnSetup(server.message, pending) && !server.reply && !memory.reply
        && !hasOwnCompletion(server.message, pending) && !openingConflicts(server, pending.target, pending).length
        && !openingConflicts(memory, pending.target, pending).length) return 'generate';
      if (originalChatConflicts(server, memory, pending.target).length) return 'continue';
      const book = await adapter.readWorldbook(session, pending.worldbookName);
      return book && !acceptsWorldbook(book, pending, server, memory) ? 'replace-worldbook' : 'continue';
    },
    retryWithNewWorldbook: (): Promise<void> => single('opening retry', async (scope) => {
      if (!activeRecovery) throw new CreatorError('The current chat has no pending opening.');
      metadataBaseline = null;
      const { pending: old, step } = activeRecovery;
      const server = await cancellableStep(scope, () => adapter.readChat(scope, old.target));
      const memory = adapter.capture();
      const fields = originalChatConflicts(server, memory, old.target);
      if (fields.length) {
        throw new CreatorError('The original chat message changed. Continue verifying the same opening; the target worldbook cannot change.', undefined,
          `The original chat message changed. Continue verifying the same opening; the target worldbook cannot change. Changed fields: ${fields.join(', ')}.`);
      }
      const existing = await cancellableStep(scope, () => adapter.readWorldbook(scope, old.worldbookName));
      if (!existing || acceptsWorldbook(existing, old, server, memory)) {
        throw new CreatorError('Continue the opening with its current worldbook.');
      }
      const attemptId = uuidv4();
      const pending = openingPendingSchema.parse({ ...old, attemptId, worldbookName: openingWorldbookName(attemptId) });
      // Retire the superseded local attempt while its original checkpoint can
      // still recover an interruption, before switching the IndexedDB identity.
      if (legacyPendingAttemptId === old.attemptId) await saveRecovery(scope, { pending: old, step });
      assertDraftCurrent();
      clearLegacyPending(old);
      await commit(scope, { pending, step });
    }),
    pending: () => activeRecovery ? structuredClone(activeRecovery.pending) : null,
    /** Whether this frame verified the pending attempt on the server and only its local cleanup remains. */
    savedPending: () => activeRecovery !== null && activeRecovery.pending.attemptId === verifiedAttempt,
    rawDraft: () => {
      const backup = recovery?.raw() ?? null;
      if (!recoveryLoaded) return backup;
      try { return store?.raw() ?? backup; }
      catch (error) {
        if (backup === null) throw error;
        return backup;
      }
    },
    resetDraft: () => {
      assertCurrent();
      if (inFlight) throw new CreatorError('An opening is in progress. Wait for it to finish or stop it before resetting.');
      if (!recoveryLoaded) throw new CreatorError('Could not read opening recovery in this browser. Reload and retry.');
      if (activeRecovery || recovery?.raw()) throw new CreatorError('An opening is pending. Continue submitting it and retain the recovery record.');
      try { store?.reset(); }
      catch (error) {
        if (error instanceof OpeningStorageError && error.code === 'conflict') reportStorageConflict();
        throw error;
      }
      initialError = null;
    },
    reloadDraft: async () => {
      const restored = await loadDraft();
      metadataBaseline = null; initialError = null;
      sticky.delete('storage-conflict');
      if (draftEpoch.ended && !session.ended) draftEpoch = session.child('draft epoch');
      return restored;
    },
    legacyPresets: () => readLegacyOpeningPresets(adapter.sourceWindow.localStorage),
    rawLegacyPresets: () => readRawLegacyOpeningPresets(adapter.sourceWindow.localStorage),
    /** Replays a kept invalidation or conflict first, so a late subscriber starts from the session's state. */
    subscribe: (listener: (event: HostEvent) => void) => {
      for (const event of [...sticky.values()]) listener(event);
      listeners.add(listener); return () => { listeners.delete(listener); };
    },
    dispose: () => { session.end('disposed'); listeners.clear(); },
  };
}
export type CharacterCreatorHost = Awaited<ReturnType<typeof createCharacterCreatorSession>>;
