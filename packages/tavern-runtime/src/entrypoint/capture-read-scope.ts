/**
 * Owns Workshop capture reads: the uncached read bridge and per-capture read
 * scopes with request sharing, lease cancellation, session or durable
 * freshness, shared in-flight host loads and bounded read timing. Native
 * writers never receive a capture scope. See
 * docs/compose/spec/workshop-tavern-capture-read-scope.md.
 */
import { isHostRecord as isRecord } from '../host-operations/values';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';

import { WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT, sameHostValue } from '@daoyuan/domain/tavern';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { runnerTimers } from '@daoyuan/effect-kit/timers';
import type { TimerPort } from '@daoyuan/effect-kit/timer-port';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';

import { HOST_READ_TIMEOUT_MS, HostOperationEndedError, WorkshopTavernHostError } from '../host-operations/errors';
import type {
  TavernBodyProgress,
  TavernFrame,
  TavernResponseObserver,
} from '../host-operations/tavern-frame';
import {
  sessionWorldbookNamesSchema,
  type PersistedWorldbookStore,
  type PersistedSettingsReader,
  type CharacterWorldbookBindings,
  type WorkshopWorldbookState,
  cloneHostValue,
  getCurrentCharacterRegexState,
  samePersistedHostValue,
  parseCharacterWorldbookBindings,
  createPersistedWorldbookStore,
  readWorkshopWorldbookState,
  projectPersistedWorldbookEntries,
  readCharacterRegexesFromPayload,
  withoutHostAssignedRegexIds,
  readCharacterScriptTrees,
  characterScriptTreesWritable,
  characterExtensions,
  persistedSettingsReader,
  readTavernHelperScopeScriptIds,
  helperSavesCurrentCard,
  readHelperCharacterKey,
  additionalBindingsFromRows,
  fetchPersistedSettings,
  BindingSettings,
  compareLoadedCharacterScripts,
  sameCharacterScriptsIgnoringRuntimeState,
} from './owner-host';
import type { CharacterRegexCapture, CharacterScriptCapture } from '../shared/character-bridge';
import type { ReadEvidence, WorkshopTavernReadFreshness, WorldbookSnapshot } from '../shared/read-bridge';
import { describeWorkshopCharacterLinks, isCompleteRosterCard } from './character-links';
import { hostCall, thrownAsFailure, untilAborted } from '../shared/host-effect';

const MAX_TRACKED_READS = 2_048;

/** A persisted character read; interrupting it releases what it holds. */
type PersistedCharacterReader = (avatar: string) => Effect.Effect<unknown, unknown>;

type RequestEvidence = ReadEvidence['requests'][number];

type ReadTiming = {
  readonly endpoint: RequestEvidence['endpoint'];
  readonly startedAt: number;
  respondedAt?: number;
  /** Live body progress, once the response headers arrived. */
  body?: TavernBodyProgress;
  settledAt?: number;
  failed?: boolean;
};

/** An owned persistence read that the consumers of one capture scope share. */
type SharedRead<T> = Readonly<{
  /** Waits for the request; interrupting the wait releases this consumer's lease, not the request. */
  consume: Effect.Effect<T, unknown>;
  abort(reason: unknown): void;
  readonly abandoned: boolean;
  /** The request succeeded: its consumers have the value, or join it at once. */
  readonly succeeded: boolean;
}>;

function captureRawScriptTrees(frame: TavernFrame, trees: readonly unknown[]): readonly unknown[] {
  return Object.freeze(trees.map(tree => {
    try { return cloneHostValue(frame.window, tree); } catch {
      // Non-cloneable runtime data is retained for this item's diagnosis.
      // Writes recapture persistence and require an exact JSON roundtrip.
      return tree;
    }
  }));
}

/**
 * Tavern Helper's character script collection API (`src/function/script.ts`),
 * which every script iframe inherits from Tavern Helper. Without both the
 * reader and the activation setter the host cannot install scripts.
 */
export function hasTavernHelperScriptCollection(frame: TavernFrame): boolean {
  return frame.has('getScriptTrees') && frame.has('replaceScriptTrees');
}

/**
 * Read options are optional so historical adapters keep calling without them.
 * The wait signal can belong to another bundle's realm, so check its shape.
 */
export function readOptionalSignal(options: unknown): AbortSignal | undefined {
  if (!isRecord(options) || options.signal === undefined) return undefined;
  const signal = options.signal;
  if (
    !isRecord(signal)
    || typeof signal.aborted !== 'boolean'
    || typeof signal.addEventListener !== 'function'
    || typeof signal.removeEventListener !== 'function'
  ) {
    throw new TypeError('Workshop read signal is invalid');
  }
  return signal as unknown as AbortSignal;
}


/** Why a request ends whose every consumer stopped waiting; no consumer receives it. */
const leasesEnded = new HostOperationEndedError('cancelled');

/**
 * A consumer holds a lease until its wait ends. The request is aborted only
 * when its last lease ends before it settles, or when the scope closes; an
 * aborted request fails its remaining consumers with the reason. Aborting
 * stops client transfer and parsing; it does not prove that SillyTavern
 * stopped work its handler had already started. The abort carries a reason
 * no fiber interruption can, so the request owns an `AbortController`.
 */
function createSharedRead<T>(
  runner: EffectRunner,
  start: Effect.Effect<T, unknown>,
): SharedRead<T> {
  const controller = new AbortController();
  let leases = 0;
  const request = runner.runFork(untilAborted(start, controller.signal));
  const abort = (reason: unknown) => {
    if (request.pollUnsafe() === undefined && !controller.signal.aborted) controller.abort(reason);
  };
  return Object.freeze({
    get abandoned() { return controller.signal.aborted; },
    get succeeded() {
      const exit = request.pollUnsafe();
      return exit !== undefined && Exit.isSuccess(exit);
    },
    abort,
    consume: Effect.suspend(() => {
      leases += 1;
      let held = true;
      const release = (): boolean => {
        if (!held) return false;
        held = false;
        leases -= 1;
        return true;
      };
      return Fiber.join(request).pipe(
        Effect.onInterrupt(() => Effect.sync(() => {
          if (release() && leases === 0) abort(leasesEnded);
        })),
        Effect.ensuring(Effect.sync(release)),
      );
    }),
  });
}

/** Unknown or absent options keep a historical adapter's scope durable. */
export function readScopeFreshness(options: unknown): WorkshopTavernReadFreshness {
  return isRecord(options) && options.freshness === 'session' ? 'session' : 'durable';
}

/**
 * Session sources answer from state this Tavern page already loaded, without a
 * settings or character request: Helper's getCharWorldbookNames('current') and
 * getWorldbookNames, and the raw current-character card that
 * RawCharacter.getRegexScripts also returns. They serve previews and runtime
 * refreshes, which describe what this session uses. They are not durable
 * evidence: unsaved bindings, duplicate charLore records and edits from another
 * tab or device stay invisible until a durable scope reads persistence, which
 * apply preflight and final readback always do. A character that SillyTavern
 * has not fully loaded (`shallow`) has no complete card, so its reads stay
 * durable.
 */
function readSessionCharacter(
  frame: TavernFrame,
): ReturnType<typeof getCurrentCharacterRegexState> | null {
  const state = getCurrentCharacterRegexState(frame);
  return isCompleteRosterCard(state.character) ? state : null;
}

function captureSessionCharacterBindings(
  frame: TavernFrame,
): CharacterWorldbookBindings | null {
  if (readSessionCharacter(frame) === null) return null;
  const bindings = readCurrentCharacterBindings(frame);
  return Object.freeze({
    primary: bindings.primary,
    additional: Object.freeze(cloneHostValue(frame.window, [...bindings.additional])),
  });
}

function captureSessionCharacterRegexes(
  frame: TavernFrame,
): CharacterRegexCapture | null {
  const state = readSessionCharacter(frame);
  if (state === null) return null;
  const extensions = (state.character.data as Record<string, unknown>).extensions;
  // SillyTavern reads anything but an array as no scoped Regex.
  const scoped = isRecord(extensions) && Array.isArray(extensions.regex_scripts)
    ? extensions.regex_scripts
    : undefined;
  return Object.freeze({
    target: Object.freeze({ sessionIndex: state.characterId, avatar: state.avatar }),
    // The raw array keeps substituteRegex and unknown fields. Snapshot the
    // shared memory reference so later host edits cannot change this capture.
    rawRegexes: Object.freeze(cloneHostValue(frame.window, scoped ?? [])),
  });
}

/** This page's loaded card, which is what Helper's character store loaded. */
function captureSessionCharacterScripts(
  frame: TavernFrame,
): CharacterScriptCapture | null {
  const state = readSessionCharacter(frame);
  if (state === null) return null;
  return Object.freeze({
    target: Object.freeze({ sessionIndex: state.characterId, avatar: state.avatar }),
    rawTrees: captureRawScriptTrees(frame, readCharacterScriptTrees(state.character)),
    containerWritable: characterScriptTreesWritable(state.character),
    ...readTavernHelperScopeScriptIds(frame),
  });
}

function readSessionWorldbookNames(frame: TavernFrame): readonly string[] | null {
  if (!frame.has('getWorldbookNames')) return null;
  const names = sessionWorldbookNamesSchema.safeParse(frame.readWorldbookNames());
  if (!names.success) {
    throw new WorkshopTavernHostError('schema-invalid', 'SillyTavern Worldbook names are incompatible');
  }
  return Object.freeze([...names.data]);
}

/**
 * What a reader takes from a present book. A legacy caller states none and
 * gets a detached raw book with every entry projected. A current adapter only
 * serializes or validates the raw at once and keeps no reference to it, so
 * `entries` lends it and `fingerprint` also leaves out the entry projection.
 * The raw is the scope's own parse of the response, which no consumer
 * modifies and SillyTavern never holds.
 */
type WorldbookSnapshotShape = 'legacy' | 'entries' | 'fingerprint';

function readWorldbookSnapshotShape(options: unknown): WorldbookSnapshotShape {
  if (!isRecord(options)) return 'legacy';
  return options.shape === 'entries' || options.shape === 'fingerprint' ? options.shape : 'legacy';
}

const readWorkshopWorldbookSnapshot = Effect.fn('tavern.read-worldbook-snapshot')(function* (
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  worldbookName: unknown,
  shape: WorldbookSnapshotShape,
) {
  if (typeof worldbookName !== 'string') {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  const state = yield* readWorkshopWorldbookState(store, worldbookName);
  if (state.status === 'absent') {
    return Object.freeze({ status: 'absent' }) satisfies WorldbookSnapshot;
  }
  if (!isRecord(state.raw) || !isRecord(state.raw.entries)) {
    throw new WorkshopTavernHostError('worldbook-response-invalid', 'SillyTavern Worldbook data is incompatible');
  }
  return Object.freeze({
    status: 'present',
    raw: shape === 'legacy' ? cloneHostValue(frame.window, state.raw) : state.raw,
    entries: shape === 'fingerprint'
      ? Object.freeze([])
      : projectPersistedWorldbookEntries(frame.window, state.raw),
  }) satisfies WorldbookSnapshot;
}, thrownAsFailure);

/**
 * Read-only capabilities share decoding with the fresh legacy bridge. Each is
 * the owner bridge's Promise ABI: its `signal` option bounds the call, and
 * aborting it rejects with the signal's reason.
 */
export function createWorkshopReadBridge(
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  runner: EffectRunner,
  readCharacter: PersistedCharacterReader = (avatar) => hostCall((signal) => frame.fetchCharacter(avatar, { signal })),
  readSettings: PersistedSettingsReader = persistedSettingsReader(frame),
  freshness: WorkshopTavernReadFreshness = 'durable',
  readCachedWorldbook?: (name: string) => Effect.Effect<WorkshopWorldbookState | null, unknown>,
) {
  const scriptsAvailable = hasTavernHelperScriptCollection(frame);
  /** Validates and runs a call as one Promise; an invalid argument rejects it. */
  const call = <A>(options: unknown, read: () => Effect.Effect<A, unknown>): Promise<A> => runPromise(
    Effect.suspend(() => untilAborted(read(), readOptionalSignal(options))).pipe(thrownAsFailure),
    { runner },
  );
  return Object.freeze({
    getCharWorldbookNames: (character: unknown, options?: unknown) => call(options, () => {
      if (character !== 'current') {
        throw new TypeError('Workshop character binding target is invalid');
      }
      const session = freshness === 'session' ? captureSessionCharacterBindings(frame) : null;
      return session === null ? captureWorkshopCharacterBindings(frame, readCharacter, readSettings) : Effect.succeed(session);
    }),
    getWorldbookNames: (options?: unknown) => call(options, () => store.listNames()),
    getWorldbook: (name: unknown, options?: unknown) => call(options, () => Effect.gen(function* () {
      if (typeof name !== 'string') throw new TypeError('Workshop Worldbook name is invalid');
      // Only ownership discovery may ask for a host-cached body.
      const cached = isRecord(options) && options.scope === 'ownership' && options.cache === 'host'
        ? (readCachedWorldbook === undefined ? null : yield* readCachedWorldbook(name))
        : null;
      const state = cached ?? (yield* readWorkshopWorldbookState(store, name));
      if (state.status !== 'present') {
        throw new WorkshopTavernHostError('worldbook-missing', 'SillyTavern Worldbook data is unavailable');
      }
      return projectPersistedWorldbookEntries(
        frame.window,
        state.raw,
        isRecord(options) && options.scope === 'ownership',
      );
    })),
    readWorkshopWorldbookSnapshot: (name: unknown, options?: unknown) => call(options, () => (
      readWorkshopWorldbookSnapshot(frame, store, name, readWorldbookSnapshotShape(options))
    )),
    captureWorkshopCharacterRegexes: (options?: unknown) => call(options, () => {
      const session = freshness === 'session' ? captureSessionCharacterRegexes(frame) : null;
      return session === null ? captureWorkshopCharacterRegexes(frame, readCharacter) : Effect.succeed(session);
    }),
    // Absent when Helper cannot install scripts: script coverage is then unknown.
    ...(!scriptsAvailable ? {} : {
      captureWorkshopCharacterScripts: (options?: unknown) => call(options, () => {
        const session = freshness === 'session' ? captureSessionCharacterScripts(frame) : null;
        return session === null
          ? captureWorkshopCharacterScripts(frame, readCharacter, isRecord(options) && options.compareActive === true)
          : Effect.succeed(session);
      }),
    }),
  });
}

/**
 * Where a request is. A body read as a stream is `downloading-body` until its
 * last byte arrives. Parsing is synchronous, so no timer can observe it in
 * flight; `downloadedMs` and `parsedMs` give its duration afterwards. A
 * response without a body stream cannot separate the two and stays
 * `reading-body`.
 */
function describePhase(timing: ReadTiming): RequestEvidence['phase'] {
  if (timing.settledAt !== undefined) return timing.failed === true ? 'failed' : 'settled';
  if (timing.respondedAt === undefined) return 'awaiting-response';
  return timing.body?.receivedBytes === undefined ? 'reading-body' : 'downloading-body';
}

/**
 * Body framing and timing for one request, as offsets from its start, so a
 * download that stopped (bytes behind `content-length`, the last chunk long
 * ago) differs from a body that never began and from a slow parse. Counts and
 * times only: three framing headers, no content. Body progress is stamped on
 * the read scope's clock, which the response observer hands the HTTP reader.
 */
function describeBody(timing: ReadTiming): Omit<RequestEvidence, 'endpoint' | 'phase' | 'elapsedMs' | 'responseMs'> {
  const { body } = timing;
  if (body === undefined) return {};
  const since = (at: number | undefined) => (at === undefined ? undefined : Math.round(at - timing.startedAt));
  // One literal, so a field the adapter's strict schema does not know fails to compile
  // instead of dropping the evidence of every request.
  return {
    declaredBytes: body.declaredBytes,
    encoding: body.encoding,
    serverMs: body.serverMs,
    receivedBytes: body.receivedBytes,
    lastChunkMs: since(body.lastChunkAt),
    downloadedMs: since(body.downloadedAt),
    parsedMs: since(body.parsedAt),
  };
}

/**
 * Timing only. A capture and each write-side read have independent request
 * lists, clocks and cancellation. Nothing here owns or shares the response.
 */
export function createReadTimings(timers: TimerPort) {
  // Bounded request timing for timeout diagnostics; no names, bodies or request headers.
  const timings: ReadTiming[] = [];
  let untrackedCount = 0;
  const track = <T>(
    endpoint: RequestEvidence['endpoint'],
    read: (onResponse: TavernResponseObserver) => Effect.Effect<T, unknown>,
  ): Effect.Effect<T, unknown> => Effect.suspend(() => {
    const timing: ReadTiming = { endpoint, startedAt: timers.now() };
    if (timings.length < MAX_TRACKED_READS) timings.push(timing);
    else untrackedCount += 1;
    // The body's progress is stamped on the same clock as the request's timing.
    const observe: TavernResponseObserver = Object.assign((body: TavernBodyProgress) => {
      timing.respondedAt ??= timers.now();
      timing.body = body;
    }, { now: timers.now });
    return read(observe).pipe(Effect.onExit((exit) => Effect.sync(() => {
      timing.settledAt = timers.now();
      if (!Exit.isSuccess(exit)) timing.failed = true;
    })));
  });
  function describeWorkshopReads(): ReadEvidence {
    const now = timers.now();
    const requests: RequestEvidence[] = [];
    // Pending first. Even a scan of the whole library only allocates the reported rows.
    for (const pending of [true, false]) {
      for (const timing of timings) {
        if (requests.length === WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT) break;
        if ((timing.settledAt === undefined) !== pending) continue;
        requests.push(Object.freeze({
          endpoint: timing.endpoint,
          phase: describePhase(timing),
          elapsedMs: Math.round((timing.settledAt ?? now) - timing.startedAt),
          ...(timing.respondedAt === undefined
            ? {}
            : { responseMs: Math.round(timing.respondedAt - timing.startedAt) }),
          ...describeBody(timing),
        }));
      }
    }
    return Object.freeze({
      requests: Object.freeze(requests),
      omittedCount: timings.length + untrackedCount - requests.length,
    });
  }
  return { track, describeWorkshopReads };
}

/**
 * Each capture owns these requests; mutations never receive this store. A
 * failed request stays failed for the scope, while a request abandoned by all
 * of its consumers is restarted for a later consumer. `close` ends the scope
 * and aborts whatever is still pending. Request timings are read from
 * `timers`, the owner's clock.
 */
export function createWorkshopReadScope(
  frame: TavernFrame,
  freshness: WorkshopTavernReadFreshness,
  hostLoads: Map<string, Promise<unknown>>,
  runner: EffectRunner = liveRunner,
  timers: TimerPort = runnerTimers(runner),
  bindingSettings?: BindingSettings,
) {
  const reads = new Map<string, SharedRead<unknown>>();
  let closed = false;
  const { track, describeWorkshopReads } = createReadTimings(timers);
  const share = <T>(key: string, start: Effect.Effect<T, unknown>): Effect.Effect<T, unknown> => Effect.suspend(() => {
    if (closed) return Effect.fail(new TypeError('Workshop read scope is closed'));
    let read = reads.get(key) as SharedRead<T> | undefined;
    if (read === undefined || read.abandoned) {
      read = createSharedRead(runner, start);
      reads.set(key, read as SharedRead<unknown>);
    }
    return read.consume;
  });
  const readSettings: PersistedSettingsReader = () => share(
    'settings',
    bindingSettings ? Effect.succeed(bindingSettings)
      : Effect.map(
          track('settings', (onResponse) => fetchPersistedSettings(frame, onResponse)),
          (response) => new BindingSettings(response),
        ),
  );
  // Only the roster and its missing cards share a budget. The current
  // bindings and Worldbook scan between them have their own deadlines.
  let fallbackMs: number | undefined;
  const readRoster = (deadline?: AbortSignal) => share('roster', Effect.suspend(() => {
    const load = track('character', (onResponse) => hostCall((signal) => frame.fetchCharacters({ signal, onResponse })));
    if (!deadline) return load;
    const start = timers.now();
    fallbackMs = 0;
    return untilAborted(load, deadline).pipe(Effect.ensuring(Effect.sync(() => {
      if (!deadline.aborted) fallbackMs = HOST_READ_TIMEOUT_MS - (timers.now() - start);
    })));
  }));
  let characterAvatar: string | undefined;
  const readCharacter: PersistedCharacterReader = (avatar) => share(`character:${avatar}`, Effect.suspend(() => {
    const addressed = track('character', (onResponse) => hostCall((signal) => frame.fetchCharacter(avatar, { signal, onResponse })));
    if (avatar !== characterAvatar || !reads.get('roster')?.succeeded) return addressed;
    return readRoster().pipe(Effect.flatMap((roster) => {
      const card: unknown = Array.isArray(roster) && roster.find((row: unknown) => isRecord(row) && row.avatar === avatar);
      return isRecord(card) && isCompleteRosterCard(card) ? Effect.succeed(card) : addressed;
    }));
  }));
  const readCurrentCharacter: PersistedCharacterReader = (avatar) => Effect.suspend(() => {
    if (characterAvatar !== undefined && characterAvatar !== avatar) {
      return Effect.fail(new WorkshopTavernHostError('character-changed', 'SillyTavern character changed while reading'));
    }
    characterAvatar = avatar;
    return readCharacter(avatar);
  });
  const freshStore = createPersistedWorldbookStore(frame, readSettings);
  // Every existence check in a scope uses the name list its discovery saw.
  let sessionNames: readonly string[] | null | undefined;
  const store: PersistedWorldbookStore = {
    listNames: () => Effect.suspend(() => {
      if (freshness === 'session') sessionNames ??= readSessionWorldbookNames(frame);
      return sessionNames === null || sessionNames === undefined
        ? share('names', freshStore.listNames())
        : Effect.succeed(sessionNames);
    }).pipe(thrownAsFailure),
    read: (name) => share(`worldbook:${name}`, track('worldbook', (onResponse) => freshStore.read(name, onResponse))),
  };
  /**
   * The page's in-flight load of a book, which other bridges on the page,
   * from other releases too, join through `hostLoads`: SillyTavern cannot
   * abort it, so a second request would only repeat it. The entry is gone
   * before the load's Promise settles.
   */
  const joinHostLoad = (worldbookName: string): Effect.Effect<unknown, unknown> => hostCall(() => {
    let load = hostLoads.get(worldbookName);
    if (load === undefined) {
      const started = frame.loadWorldbook(worldbookName);
      const settled: Promise<unknown> = runPromise(hostCall(() => started).pipe(
        Effect.ensuring(Effect.sync(() => {
          if (hostLoads.get(worldbookName) === settled) hostLoads.delete(worldbookName);
        })),
      ), { runner });
      load = settled;
      hostLoads.set(worldbookName, load);
    }
    return load;
  });
  /**
   * A session scope may let ownership discovery read a body through
   * SillyTavern's loadWorldInfo. It answers from worldInfoCache when this page
   * already loaded the book, without HTTP, and otherwise fetches and caches it.
   * The cache can trail persistence written elsewhere, so it is never durable
   * ownership evidence. That request cannot be aborted, so scopes join an
   * in-flight load of the same book instead of starting another; nothing is
   * retained after it settles.
   */
  const readCachedWorldbook = (name: string): Effect.Effect<WorkshopWorldbookState | null, unknown> => {
    if (freshness !== 'session') return Effect.succeed(null);
    if (!frame.has('loadWorldInfo')) return Effect.succeed(null);
    return readWorkshopWorldbookState(store, name, (worldbookName) => share(
      `host-worldbook:${worldbookName}`,
      // Timed as a worldbook read, so a stalled cache miss still shows as pending.
      track('worldbook', () => joinHostLoad(worldbookName)),
    ));
  };
  return Object.freeze({
    ...createWorkshopReadBridge(
      frame,
      store,
      runner,
      readCurrentCharacter,
      readSettings,
      freshness,
      readCachedWorldbook,
    ),
    /** Maintenance needs the roster anyway. Keep the raw cards inside this scope. */
    loadWorkshopCharacterRoster: (options: unknown) => runPromise(
      Effect.asVoid(readRoster(readOptionalSignal(options))), { runner },
    ),
    /** Shares settings and character reads with the rest of this scope. */
    describeWorkshopCharacterLinks: (input: unknown) => runPromise(
      describeWorkshopCharacterLinks(frame, input, readSettings, readCharacter, readRoster, fallbackMs),
      { runner },
    ),
    /**
     * Pending requests first, so a timeout names what it was still waiting
     * for; as many as failure evidence carries, the rest counted.
     */
    /**
     * Ownership discovery reads every Workshop book, most of them unrelated
     * to the current card. Once its adapter has proven one unrelated, this
     * forgets the book's settled body so the scope stops retaining it.
     * Consumers still waiting hold their own reference; a later reader
     * downloads the book again. A pending or failed read stays, so a book is
     * never downloaded twice at once and a failure stays the scope's answer.
     */
    releaseWorkshopWorldbook: (name: unknown) => {
      if (typeof name !== 'string') throw new TypeError('Workshop Worldbook name is invalid');
      for (const key of [`worldbook:${name}`, `host-worldbook:${name}`]) {
        if (reads.get(key)?.succeeded === true) reads.delete(key);
      }
    },
    describeWorkshopReads,
    close: () => {
      if (closed) return;
      closed = true;
      const reason = new TypeError('Workshop read scope closed');
      for (const read of reads.values()) read.abort(reason);
    },
  });
}

const captureWorkshopCharacterRegexes = Effect.fn('tavern.capture-character-regexes')(function* (
  frame: TavernFrame,
  readCharacter: PersistedCharacterReader,
) {
  const initial = getCurrentCharacterRegexState(
    frame,
  );
  const persistedRegexes = readCharacterRegexesFromPayload(yield* readCharacter(initial.avatar));
  const final = getCurrentCharacterRegexState(frame);
  if (
    final.characterId !== initial.characterId
    || final.avatar !== initial.avatar
    || !sameHostValue(final.regexes, initial.regexes)
  ) {
    throw new WorkshopTavernHostError('character-changed', 'SillyTavern character changed while reading');
  }
  const target = Object.freeze({
    sessionIndex: initial.characterId,
    avatar: initial.avatar,
  });
  // Reading persisted Regexes does not require the character editor to be mounted
  // or its unrelated chat/metadata fields to match the latest character record.
  if (!samePersistedHostValue(withoutHostAssignedRegexIds(final.regexes, persistedRegexes), persistedRegexes)) {
    throw new WorkshopTavernHostError(
      'character-regexes-unsynchronized',
      'SillyTavern character Regexes are not synchronized with persistence',
    );
  }
  return Object.freeze({
    target,
    // Parsed from this scope's own response, which no host code holds:
    // freezing it keeps every consumer from changing it without a copy.
    rawRegexes: deepFreeze(persistedRegexes),
  }) satisfies CharacterRegexCapture;
}, thrownAsFailure);

/**
 * Whether the installed Tavern Helper can tell the current card from every
 * other: false when a release before 4.11.0, which keys character scripts by
 * display name, sees another card with the same name. Undefined when Helper
 * states no version; the owner's write then decides.
 */
function helperIdentifiesCharacter(
  frame: TavernFrame,
  state: ReturnType<typeof getCurrentCharacterRegexState>,
): boolean | undefined {
  try {
    return readHelperCharacterKey(frame, state) !== null;
  } catch {
    // Undefined is documented above: the owner's write decides and names this failure.
    return undefined;
  }
}

/**
 * Whether Tavern Helper's store holds the stored collection as Helper loads
 * it, apart from the state running scripts rewrite. False when the store
 * cannot be read: Helper's activation is then not confirmed.
 */
function helperHoldsStoredScripts(frame: TavernFrame, stored: readonly unknown[]): boolean {
  let active: unknown;
  try {
    active = frame.readScriptTrees('character');
  } catch {
    // An unreadable store confirms nothing, as documented above.
    return false;
  }
  return Array.isArray(active) && sameCharacterScriptsIgnoringRuntimeState(active, stored);
}

/**
 * Durable script capture. The persisted collection must agree with the card
 * this page loaded, apart from the state running scripts rewrite: Helper
 * saves those changes asynchronously, so an in-flight save is not a
 * disagreement. The persisted collection is the captured value; the
 * comparison's counts and difference classes go with it as evidence.
 * `compareActive` also compares Helper's collection with it: the controller
 * asks only after a script write whose outcome is unknown, when persistence
 * can hold a collection Helper never loaded.
 */
const captureWorkshopCharacterScripts = Effect.fn('tavern.capture-character-scripts')(function* (
  frame: TavernFrame,
  readCharacter: PersistedCharacterReader,
  compareActive: boolean,
) {
  const initial = getCurrentCharacterRegexState(frame);
  const persistedCharacter = yield* readCharacter(initial.avatar);
  const persisted = readCharacterScriptTrees(persistedCharacter);
  const final = getCurrentCharacterRegexState(frame);
  if (
    final.characterId !== initial.characterId
    || final.avatar !== initial.avatar
  ) {
    throw new WorkshopTavernHostError('character-changed', 'SillyTavern character changed while reading');
  }
  const comparison = compareLoadedCharacterScripts(final.character, persisted);
  const savesCurrentCard = helperSavesCurrentCard(frame, final.character, final.avatar);
  const synchronization = Object.freeze({
    ...comparison,
    ...(savesCurrentCard === undefined ? {} : { helperSavesCurrentCard: savesCurrentCard }),
  });
  const identifiesCharacter = helperIdentifiesCharacter(frame, final);
  return Object.freeze({
    target: Object.freeze({ sessionIndex: initial.characterId, avatar: initial.avatar }),
    // As for Regexes, the persisted collection is this scope's own response.
    rawTrees: deepFreeze(persisted),
    containerWritable: characterScriptTreesWritable(persistedCharacter),
    synchronized: comparison.loaded === 'compared' && comparison.differences?.length === 0,
    synchronization,
    ...(identifiesCharacter === undefined ? {} : { helperIdentifiesCharacter: identifiesCharacter }),
    ...(compareActive ? { activeMatchesStored: helperHoldsStoredScripts(frame, persisted) } : {}),
    ...readTavernHelperScopeScriptIds(frame),
  }) satisfies CharacterScriptCapture;
}, thrownAsFailure);

function readCharacterPrimaryWorldbookFromPayload(input: unknown): string | null {
  const primary = characterExtensions(input)?.world;
  if (primary === undefined || primary === null || primary === '') return null;
  if (typeof primary !== 'string') {
    throw new WorkshopTavernHostError('character-response-invalid', 'SillyTavern character persistence was not confirmed');
  }
  return primary;
}

function readCurrentCharacterBindings(
  frame: TavernFrame,
): CharacterWorldbookBindings {
  if (!frame.has('getCharWorldbookNames')) {
    throw new WorkshopTavernHostError('host-capability-unavailable', 'SillyTavern character bindings are unavailable');
  }
  return parseCharacterWorldbookBindings(frame.readCharacterWorldbooks());
}

const captureWorkshopCharacterBindings = Effect.fn('tavern.capture-character-bindings')(function* (
  frame: TavernFrame,
  readCharacter: PersistedCharacterReader,
  readSettings: PersistedSettingsReader,
) {
  const initialCharacter = getCurrentCharacterRegexState(frame);
  const initialBindings = readCurrentCharacterBindings(frame);
  const [persistedCharacter, persistedSettings] = yield* Effect.all([
    readCharacter(initialCharacter.avatar),
    readSettings(),
  ], { concurrency: 'unbounded' });
  const finalCharacter = getCurrentCharacterRegexState(frame);
  const finalBindings = readCurrentCharacterBindings(frame);
  if (
    finalCharacter.characterId !== initialCharacter.characterId
    || finalCharacter.avatar !== initialCharacter.avatar
    || !sameHostValue(finalBindings, initialBindings)
  ) {
    throw new WorkshopTavernHostError('character-changed', 'SillyTavern character changed while reading');
  }
  const persistedBindings = Object.freeze({
    primary: readCharacterPrimaryWorldbookFromPayload(persistedCharacter),
    additional: Object.freeze(cloneHostValue(
      frame.window,
      additionalBindingsFromRows(persistedSettings.rows, initialCharacter.avatar),
    )),
  });
  if (!sameHostValue(persistedBindings, finalBindings)) {
    throw new WorkshopTavernHostError('character-bindings-unsynchronized', 'SillyTavern character bindings are not synchronized');
  }
  return persistedBindings satisfies CharacterWorldbookBindings;
}, thrownAsFailure);

