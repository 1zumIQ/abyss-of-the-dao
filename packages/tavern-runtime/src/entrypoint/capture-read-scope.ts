/**
 * Owns Workshop capture reads: the uncached read bridge and per-capture read
 * scopes with request sharing, lease cancellation, session or durable
 * freshness, shared in-flight host loads and bounded read timing. Native
 * writers never receive a capture scope. See
 * docs/compose/spec/workshop-tavern-capture-read-scope.md.
 */
import { WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT } from '@daoyuan/domain/tavern';
import { systemTimers, type TimerPort } from '@daoyuan/effect-kit/timer-port';

import { WorkshopTavernHostError, readAbortReason } from '../host-operations/errors';
import type {
  TavernBodyProgress,
  TavernFrame,
  TavernResponseObserver,
} from '../host-operations/tavern-frame';
import {
  sessionWorldbookNamesSchema,
  type PersistedWorldbookStore,
  type PersistedSettingsReader,
  type CharacterRegexTarget,
  type CharacterWorldbookBindings,
  type WorkshopWorldbookState,
  isRecord,
  cloneHostValue,
  getCurrentCharacterRegexState,
  sameHostValue,
  samePersistedHostValue,
  parseCharacterWorldbookBindings,
  createPersistedWorldbookStore,
  readWorkshopWorldbookState,
  projectPersistedWorldbookEntries,
  readCharacterRegexesFromPayload,
  withoutHostAssignedRegexIds,
  readCharacterScriptTrees,
  characterScriptTreesWritable,
  readPersistedCharacter,
  readPersistedTavernSettings,
  readTavernHelperScopeScriptIds,
  helperSavesCurrentCard,
  readHelperCharacterKey,
  projectPersistedAdditionalBindings,
  compareLoadedCharacterScripts,
  sameCharacterScriptsIgnoringRuntimeState,
} from './owner-host';
import type { CharacterScriptSynchronization } from '../domain/character-script-synchronization';
import { describeWorkshopCharacterLinks } from './character-links';

const MAX_TRACKED_READS = 2_048;

type PersistedCharacterReader = (
  avatar: string,
  signal?: AbortSignal,
  onResponse?: TavernResponseObserver,
) => Promise<unknown>;

/**
 * `durable` reads persistence and compares it with loaded memory. `session`
 * reads what this Tavern page has already loaded; see readSessionCharacter.
 */
type ReadFreshness = 'session' | 'durable';

type ReadEndpoint = 'settings' | 'character' | 'worldbook';

type ReadTiming = {
  readonly endpoint: ReadEndpoint;
  readonly startedAt: number;
  respondedAt?: number;
  /** Live body progress, once the response headers arrived. */
  body?: TavernBodyProgress;
  settledAt?: number;
  failed?: boolean;
};

/** An owned persistence read that the consumers of one capture scope share. */
type SharedRead<T> = Readonly<{
  /** Rejects this consumer when its signal aborts, without waiting for the request. */
  consume(signal?: AbortSignal): Promise<T>;
  abort(reason: unknown): void;
  readonly abandoned: boolean;
}>;

type CharacterRegexCapture = Readonly<{
  target: CharacterRegexTarget;
  rawRegexes: readonly unknown[];
}>;

type CharacterScriptCapture = Readonly<{
  target: CharacterRegexTarget;
  rawTrees: readonly unknown[];
  /** IDs Helper's global and preset collections already use. */
  hostScriptIds: readonly string[];
  hostScriptIdsComplete: boolean;
  synchronized?: boolean;
  synchronization?: CharacterScriptSynchronization;
  helperIdentifiesCharacter?: boolean;
  /**
   * Whether a `{ scripts }` merge keeps Helper's other character settings:
   * false when the field is stored as an entry list. The writer checks again.
   */
  containerWritable: boolean;
  /** Present when the capture was asked to compare Helper's collection with the stored one. */
  activeMatchesStored?: boolean;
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

type WorkshopWorldbookSnapshot =
  | Readonly<{ status: 'absent' }>
  | Readonly<{
    status: 'present';
    raw: unknown;
    entries: readonly unknown[];
  }>;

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


/**
 * A consumer that passes a signal holds a lease until its wait ends. The request
 * is aborted only when its last lease ends before it settles, or when the scope
 * closes. A consumer without a signal holds its lease until settlement. Aborting
 * stops client transfer and parsing; it does not prove that SillyTavern stopped
 * work its handler had already started.
 */
function createSharedRead<T>(
  start: (signal: AbortSignal) => Promise<T>,
): SharedRead<T> {
  const controller = new AbortController();
  let leases = 0;
  let settled = false;
  const response = (async () => start(controller.signal))();
  response.then(() => { settled = true; }, () => { settled = true; });
  const abort = (reason: unknown) => {
    if (!settled && !controller.signal.aborted) controller.abort(reason);
  };
  return Object.freeze({
    get abandoned() { return controller.signal.aborted; },
    abort,
    consume: async (signal?: AbortSignal): Promise<T> => {
      if (signal === undefined) {
        leases += 1;
        return response;
      }
      if (signal.aborted) throw readAbortReason(signal);
      leases += 1;
      let release!: () => boolean;
      const cancelled = new Promise<never>((_resolve, reject) => {
        let active = true;
        const onAbort = () => {
          if (!release()) return;
          if (leases === 0) abort(signal.reason);
          reject(readAbortReason(signal));
        };
        release = () => {
          if (!active) return false;
          active = false;
          leases -= 1;
          signal.removeEventListener('abort', onAbort);
          return true;
        };
        signal.addEventListener('abort', onAbort);
      });
      try {
        return await Promise.race([response, cancelled]);
      } finally {
        release();
      }
    },
  });
}

/** Unknown or absent options keep a historical adapter's scope durable. */
export function readScopeFreshness(options: unknown): ReadFreshness {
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
  return state.character.shallow === true || !isRecord(state.character.data)
    ? null
    : state;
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

async function readWorkshopWorldbookSnapshot(
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  worldbookName: unknown,
  signal?: AbortSignal,
): Promise<WorkshopWorldbookSnapshot> {
  if (typeof worldbookName !== 'string') {
    throw new TypeError('Workshop Worldbook name is invalid');
  }
  const state = await readWorkshopWorldbookState(
    store,
    worldbookName,
    signal,
  );
  if (state.status === 'absent') {
    return Object.freeze({ status: 'absent' });
  }
  if (!isRecord(state.raw)) {
    throw new WorkshopTavernHostError('worldbook-response-invalid', 'SillyTavern Worldbook data is incompatible');
  }
  return Object.freeze({
    status: 'present',
    raw: cloneHostValue(frame.window, state.raw),
    entries: projectPersistedWorldbookEntries(frame.window, state.raw),
  });
}

/** Read-only capabilities share decoding with the fresh legacy bridge. */
export function createWorkshopReadBridge(
  frame: TavernFrame,
  store: PersistedWorldbookStore,
  readCharacter: PersistedCharacterReader = (avatar, signal) => readPersistedCharacter(frame, avatar, signal),
  readSettings: PersistedSettingsReader = (signal) => readPersistedTavernSettings(frame, signal),
  freshness: ReadFreshness = 'durable',
  readCachedWorldbook?: (name: string, signal?: AbortSignal) => Promise<WorkshopWorldbookState | null>,
) {
  const scriptsAvailable = hasTavernHelperScriptCollection(frame);
  return Object.freeze({
    getCharWorldbookNames: async (character: unknown, options?: unknown) => {
      if (character !== 'current') {
        throw new TypeError('Workshop character binding target is invalid');
      }
      const signal = readOptionalSignal(options);
      return (freshness === 'session' ? captureSessionCharacterBindings(frame) : null)
        ?? captureWorkshopCharacterBindings(frame, readCharacter, readSettings, signal);
    },
    getWorldbookNames: (options?: unknown) => store.listNames(readOptionalSignal(options)),
    getWorldbook: async (name: unknown, options?: unknown) => {
      if (typeof name !== 'string') throw new TypeError('Workshop Worldbook name is invalid');
      const signal = readOptionalSignal(options);
      // Only ownership discovery may ask for a host-cached body.
      const cached = isRecord(options) && options.scope === 'ownership' && options.cache === 'host'
        ? await readCachedWorldbook?.(name, signal) ?? null
        : null;
      const state = cached ?? await readWorkshopWorldbookState(store, name, signal);
      if (state.status !== 'present') {
        throw new WorkshopTavernHostError('worldbook-missing', 'SillyTavern Worldbook data is unavailable');
      }
      return projectPersistedWorldbookEntries(
        frame.window,
        state.raw,
        isRecord(options) && options.scope === 'ownership',
      );
    },
    readWorkshopWorldbookSnapshot: (name: unknown, options?: unknown) => (
      readWorkshopWorldbookSnapshot(frame, store, name, readOptionalSignal(options))
    ),
    captureWorkshopCharacterRegexes: async (options?: unknown) => {
      const signal = readOptionalSignal(options);
      return (freshness === 'session' ? captureSessionCharacterRegexes(frame) : null)
        ?? captureWorkshopCharacterRegexes(frame, readCharacter, signal);
    },
    // Absent when Helper cannot install scripts: script coverage is then unknown.
    ...(!scriptsAvailable ? {} : {
      captureWorkshopCharacterScripts: async (options?: unknown) => {
        const signal = readOptionalSignal(options);
        return (freshness === 'session'
          ? captureSessionCharacterScripts(frame)
          : null)
          ?? captureWorkshopCharacterScripts(
            frame,
            readCharacter,
            signal,
            isRecord(options) && options.compareActive === true,
          );
      },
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
function describePhase(timing: ReadTiming): string {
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
function describeBody(timing: ReadTiming): Readonly<Record<string, number | string>> {
  const body = timing.body;
  if (body === undefined) return {};
  const since = (at: number) => Math.round(at - timing.startedAt);
  return {
    ...(body.declaredBytes === undefined ? {} : { declaredBytes: body.declaredBytes }),
    ...(body.encoding === undefined ? {} : { encoding: body.encoding }),
    ...(body.serverMs === undefined ? {} : { serverMs: body.serverMs }),
    ...(body.receivedBytes === undefined ? {} : { receivedBytes: body.receivedBytes }),
    ...(body.lastChunkAt === undefined ? {} : { lastChunkMs: since(body.lastChunkAt) }),
    ...(body.downloadedAt === undefined ? {} : { downloadedMs: since(body.downloadedAt) }),
    ...(body.parsedAt === undefined ? {} : { parsedMs: since(body.parsedAt) }),
  };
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
  freshness: ReadFreshness,
  hostLoads: Map<string, Promise<unknown>>,
  timers: TimerPort = systemTimers,
) {
  const reads = new Map<string, SharedRead<unknown>>();
  let closed = false;
  // Bounded request timing for timeout diagnostics; no names, bodies or request headers.
  const timings: ReadTiming[] = [];
  let untrackedCount = 0;
  const track = <T>(endpoint: ReadEndpoint, read: (onResponse: TavernResponseObserver) => Promise<T>): Promise<T> => {
    const timing: ReadTiming = { endpoint, startedAt: timers.now() };
    if (timings.length < MAX_TRACKED_READS) timings.push(timing);
    else untrackedCount += 1;
    // The body's progress is stamped on the same clock as the request's timing.
    const observe: TavernResponseObserver = Object.assign((body: TavernBodyProgress) => {
      timing.respondedAt ??= timers.now();
      timing.body = body;
    }, { now: timers.now });
    const response = read(observe);
    response.then(
      () => { timing.settledAt = timers.now(); },
      () => { timing.settledAt = timers.now(); timing.failed = true; },
    );
    return response;
  };
  const share = <T>(
    key: string,
    start: (signal: AbortSignal) => Promise<T>,
    signal?: AbortSignal,
  ): Promise<T> => {
    if (closed) return Promise.reject(new TypeError('Workshop read scope is closed'));
    if (signal?.aborted === true) return Promise.reject(readAbortReason(signal));
    let read = reads.get(key) as SharedRead<T> | undefined;
    if (read === undefined || read.abandoned) {
      read = createSharedRead(start);
      reads.set(key, read as SharedRead<unknown>);
    }
    return read.consume(signal);
  };
  const readSettings: PersistedSettingsReader = (signal) => share(
    'settings',
    (owned) => track('settings', (onResponse) => readPersistedTavernSettings(frame, owned, onResponse)),
    signal,
  );
  const readCharacter: PersistedCharacterReader = (avatar, signal) => share(
    `character:${avatar}`,
    (owned) => track('character', (onResponse) => readPersistedCharacter(frame, avatar, owned, onResponse)),
    signal,
  );
  const readRoster = (signal?: AbortSignal) => share(
    'roster', owned => track('character', onResponse => frame.fetchCharacters({ signal: owned, onResponse })), signal,
  );
  let characterAvatar: string | undefined;
  const readCurrentCharacter: PersistedCharacterReader = (avatar, signal) => {
    if (characterAvatar !== undefined && characterAvatar !== avatar) {
      return Promise.reject(new WorkshopTavernHostError('character-changed', 'SillyTavern character changed while reading'));
    }
    characterAvatar = avatar;
    return readCharacter(avatar, signal);
  };
  const freshStore = createPersistedWorldbookStore(frame, readSettings);
  // Every existence check in a scope uses the name list its discovery saw.
  let sessionNames: readonly string[] | null | undefined;
  const store: PersistedWorldbookStore = {
    listNames: async (signal) => {
      if (freshness === 'session') sessionNames ??= readSessionWorldbookNames(frame);
      return sessionNames ?? share('names', (owned) => freshStore.listNames(owned), signal);
    },
    read: (name, signal) => share(`worldbook:${name}`, (owned) => track(
      'worldbook',
      (onResponse) => freshStore.read(name, owned, onResponse),
    ), signal),
  };
  /**
   * A session scope may let ownership discovery read a body through
   * SillyTavern's loadWorldInfo. It answers from worldInfoCache when this page
   * already loaded the book, without HTTP, and otherwise fetches and caches it.
   * The cache can trail persistence written elsewhere, so it is never durable
   * ownership evidence. That request cannot be aborted, so scopes join an
   * in-flight load of the same book instead of starting another; nothing is
   * retained after it settles.
   */
  const readCachedWorldbook = async (
    name: string,
    signal?: AbortSignal,
  ): Promise<WorkshopWorldbookState | null> => {
    if (freshness !== 'session') return null;
    if (!frame.has('loadWorldInfo')) return null;
    return readWorkshopWorldbookState(store, name, signal, (worldbookName, consumer) => share(
      `host-worldbook:${worldbookName}`,
      // Timed as a worldbook read, so a stalled cache miss still shows as pending.
      () => track('worldbook', () => {
        let load = hostLoads.get(worldbookName);
        if (load === undefined) {
          const started = frame.loadWorldbook(worldbookName);
          load = started.finally(() => {
            if (hostLoads.get(worldbookName) === load) hostLoads.delete(worldbookName);
          });
          hostLoads.set(worldbookName, load);
        }
        return load;
      }),
      consumer,
    ));
  };
  return Object.freeze({
    ...createWorkshopReadBridge(
      frame,
      store,
      readCurrentCharacter,
      readSettings,
      freshness,
      readCachedWorldbook,
    ),
    /** Shares settings and character reads with the rest of this scope. */
    describeWorkshopCharacterLinks: (input: unknown) => describeWorkshopCharacterLinks(frame, input, readSettings, readCharacter, readRoster),
    /**
     * Pending requests first, so a timeout names what it was still waiting
     * for; as many as failure evidence carries, the rest counted.
     */
    describeWorkshopReads: () => {
      const now = timers.now();
      const ordered = [
        ...timings.filter((timing) => timing.settledAt === undefined),
        ...timings.filter((timing) => timing.settledAt !== undefined),
      ];
      return Object.freeze({
        requests: Object.freeze(ordered.slice(0, WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT).map((timing) => Object.freeze({
          endpoint: timing.endpoint,
          phase: describePhase(timing),
          elapsedMs: Math.round((timing.settledAt ?? now) - timing.startedAt),
          ...(timing.respondedAt === undefined
            ? {}
            : { responseMs: Math.round(timing.respondedAt - timing.startedAt) }),
          ...describeBody(timing),
        }))),
        omittedCount: Math.max(0, ordered.length - WORKSHOP_TAVERN_FAILURE_EVIDENCE_ITEM_LIMIT) + untrackedCount,
      });
    },
    close: () => {
      if (closed) return;
      closed = true;
      const reason = new TypeError('Workshop read scope closed');
      for (const read of reads.values()) read.abort(reason);
    },
  });
}

async function captureWorkshopCharacterRegexes(
  frame: TavernFrame,
  readCharacter: PersistedCharacterReader,
  signal?: AbortSignal,
): Promise<CharacterRegexCapture> {
  const initial = getCurrentCharacterRegexState(
    frame,
  );
  const persistedRegexes = readCharacterRegexesFromPayload(await readCharacter(initial.avatar, signal));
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
    rawRegexes: Object.freeze(cloneHostValue(frame.window, persistedRegexes)),
  });
}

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
  } catch { return undefined; }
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
async function captureWorkshopCharacterScripts(
  frame: TavernFrame,
  readCharacter: PersistedCharacterReader,
  signal?: AbortSignal,
  compareActive = false,
): Promise<CharacterScriptCapture> {
  const initial = getCurrentCharacterRegexState(frame);
  const persistedCharacter = await readCharacter(initial.avatar, signal);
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
  const synchronization: CharacterScriptSynchronization = Object.freeze({
    ...comparison,
    ...(savesCurrentCard === undefined ? {} : { helperSavesCurrentCard: savesCurrentCard }),
  });
  const identifiesCharacter = helperIdentifiesCharacter(frame, final);
  return Object.freeze({
    target: Object.freeze({ sessionIndex: initial.characterId, avatar: initial.avatar }),
    rawTrees: captureRawScriptTrees(frame, persisted),
    containerWritable: characterScriptTreesWritable(persistedCharacter),
    synchronized: comparison.loaded === 'compared' && comparison.differences?.length === 0,
    synchronization,
    ...(identifiesCharacter === undefined ? {} : { helperIdentifiesCharacter: identifiesCharacter }),
    ...(compareActive ? { activeMatchesStored: helperHoldsStoredScripts(frame, persisted) } : {}),
    ...readTavernHelperScopeScriptIds(frame),
  });
}

function readCharacterPrimaryWorldbookFromPayload(input: unknown): string | null {
  if (!isRecord(input)) {
    throw new WorkshopTavernHostError('character-response-invalid', 'SillyTavern character persistence was not confirmed');
  }
  const body = isRecord(input.data) ? input.data : input;
  const extensions = isRecord(body.extensions) ? body.extensions : undefined;
  const primary = extensions?.world;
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

async function captureWorkshopCharacterBindings(
  frame: TavernFrame,
  readCharacter: PersistedCharacterReader,
  readSettings: PersistedSettingsReader,
  signal?: AbortSignal,
): Promise<CharacterWorldbookBindings> {
  const initialCharacter = getCurrentCharacterRegexState(frame);
  const initialBindings = readCurrentCharacterBindings(frame);
  const [persistedCharacter, persistedSettings] = await Promise.all([
    readCharacter(initialCharacter.avatar, signal),
    readSettings(signal),
  ]);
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
      projectPersistedAdditionalBindings(
        persistedSettings,
        initialCharacter.avatar,
      ),
    )),
  });
  if (!sameHostValue(persistedBindings, finalBindings)) {
    throw new WorkshopTavernHostError('character-bindings-unsynchronized', 'SillyTavern character bindings are not synchronized');
  }
  return persistedBindings;
}

