'use client';
import * as Clock from 'effect/Clock';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { createLifetime, type TimerSlot } from '@daoyuan/effect-kit/lifetime';
import { reportDefect } from '@daoyuan/effect-kit/defect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { fork, liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import { messages } from './messages';
import { DEFAULT_LOCALE, translate } from '@daoyuan/i18n/core';

import {
  APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS,
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  APPLAUSE_MAX_WRITE_RETRY_AFTER_SECONDS,
  APPLAUSE_ORIGIN_AGE_HEADER,
  encodeApplausePostRequest,
  parseApplausePostResponse,
  parseApplauseRankingResponse,
  parseApplauseWeeklyResponse,
  parseCanonicalIsoTimestamp,
} from '@daoyuan/applause/protocol';
import {
  APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_MAX_BATCH_CHARACTERS,
  APPLAUSE_MAX_BATCH_DELTA,
  APPLAUSE_PERIOD_KEYS,
  getApplausePeriodEndMs,
  rankApplauseCounts,
  rankApplauseDimension,
  type ApplauseCounts,
  type ApplauseIncrement,
  type ApplausePeriodKey,
  type ApplausePeriods,
  type ApplauseReadState,
} from '@daoyuan/applause/domain';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getActiveApplauseCharacterById,
} from '@daoyuan/content/character/registry';
import {
  APPLAUSE_QUOTA_CHANNEL_NAME,
  APPLAUSE_QUOTA_STORAGE_KEY,
  characterQuotaAuthorityToValue,
  encodeApplauseQuotaBroadcastMessage,
  encodeApplauseQuotaSessionRecord,
  getClientBeijingDayWindow,
  parseApplauseQuotaBroadcastMessage,
  parseApplauseQuotaAuthorities,
  parseApplauseQuotaSessionRecord,
  quotaAuthorityToValue,
  type ApplauseCharacterQuotaAuthority,
  type ApplauseQuotaAuthority,
  type ApplauseQuotaAuthorities,
  type ApplauseQuotaSessionRecord,
  type ApplauseQuotaSnapshot,
} from './quota';
import { isAuthSessionKey } from '@daoyuan/auth/contracts';
import type {
  ApplauseAuthority,
  ApplauseAuthorizationBinding,
  ApplauseCharacterSnapshot,
  ApplauseClientEnvironment,
  ApplauseGlobalSnapshot,
  ApplauseLongPressSession,
  ApplauseLongPressUpdate,
  ApplauseActionFailure,
  ApplauseActionFailureKey,
  ApplauseWriteRef,
  ApplauseNotice,
  ApplausePeriodAuthority,
  ApplauseRankingSnapshot,
  ApplauseQuotaPrefetchResult,
  ApplauseStorePort,
  ApplauseWeeklyRankingSnapshot,
  ApplauseBroadcastChannel,
  ApplauseSessionStorage,
} from './client-store-contract';
import { announceApplauseAuthRequired } from './auth-events';


// The final propagation headroom is reserved for one foreground request.
const ACTIVE_REQUEST_TIMEOUT_MS = APPLAUSE_CACHE_FRESHNESS_HEADROOM_MS;
// HTTP Date is only precise to whole seconds. Treat timestamps within the
// same HTTP second as concurrent so normal cross-machine clock skew cannot
// turn a valid 200 ranking response into a failed read.
const HTTP_DATE_PRECISION_MS = 1_000;
// The lazy five-dimension read can pay a cold route/function startup cost.
// Its response is still rejected by computeFreshness when the authority has
// expired, so a wider transport deadline does not extend data freshness.
const FULL_RANKING_REQUEST_TIMEOUT_MS = 10_000;
const IDLE_FLUSH_MS = 1_000;
const MAX_FLUSH_MS = 3_000;
const SERVICE_COOLDOWN_SECONDS = 60;
const DEFAULT_RATE_COOLDOWN_SECONDS = 10;
const MAX_READ_RETRY_AFTER_SECONDS = 86_400;
const NOTICE_DEDUPE_MS = 10_000;


type Freshness = {
  authorityAtMs: number;
  serverAtReceiptMs: number;
  totalDeadlineMono: number;
  periodDeadlinesMono: Record<ApplausePeriodKey, number>;
  periodBoundaryDeadlinesMono: Record<ApplausePeriodKey, number>;
};

type FreshnessOptions = {
  budgetMs?: number;
  rejectFutureTimestamp: boolean;
  responseDate?: string | null;
};

type CharacterEntry = {
  buttonWeek?: ApplausePeriodAuthority;
  pending: number;
  inFlight: number;
  revision: number;
  deferredWeek?: ApplausePeriodAuthority;
  readState: ApplauseReadState;
  statsTotal?: ApplauseAuthority;
  periods: Partial<Record<ApplausePeriodKey, ApplausePeriodAuthority>>;
};

type PendingBatch = {
  authorizationId: string;
  increments: ApplauseIncrement[];
  generation: number;
  /** The write sequence its applause was accepted under. */
  sequence: number;
};

type LongPressSessionState = ApplauseLongPressSession & {
  characterId: number;
  held: number;
  committed: number;
  quotaGate: 'pending' | 'fallback' | 'released';
  ended: boolean;
};

type SingleCharacterBatch = {
  characterId: number;
  delta: number;
};

type QuotaRequestMarker = ApplauseQuotaSessionRecord['request'];

/** The environment with both clocks settled: the caller's, else the runner's. */
type ClockedEnvironment = ApplauseClientEnvironment & Readonly<{
  runner: EffectRunner;
  wallNow: () => number;
  monoNow: () => number;
}>;

function platformMonoNow(): number {
  return typeof performance === 'undefined' ? Date.now() : performance.now();
}

function withClocks(env: ApplauseClientEnvironment): ClockedEnvironment {
  // A runner other than the live one brings its own clocks. Otherwise the
  // store reads the platform clocks it has always used (Effect's live
  // monotonic clock reads process.hrtime under Node).
  const injected = env.runner === liveRunner ? undefined : env.runner;
  return {
    ...env,
    runner: env.runner ?? liveRunner,
    wallNow: env.wallNow ?? (injected ? () => injected.runSync(Clock.currentTimeMillis) : Date.now),
    monoNow: env.monoNow ?? (injected ? () => Number(injected.runSync(Clock.monotonicTimeNanos)) / 1_000_000 : platformMonoNow),
  };
}

/** A request that outlasted its deadline; the store treats it like any unreachable read or write. */
export class ApplauseRequestTimedOut extends Data.TaggedError('ApplauseRequestTimedOut')<{
  readonly path: string;
  readonly timeoutMs: number;
}> {}

const defaultEnvironment: ApplauseClientEnvironment = {
  fetch: (...args) => globalThis.fetch(...args),
  sessionStorage: (() => {
    if (typeof window === 'undefined') return undefined;
    try {
      return window.sessionStorage;
    } catch {
      return undefined;
    }
  })(),
  createBroadcastChannel: typeof BroadcastChannel === 'undefined'
    ? undefined
    : (name) => new BroadcastChannel(name),
};

function emptyEntry(): CharacterEntry {
  return {
    pending: 0,
    inFlight: 0,
    revision: 0,
    readState: 'idle',
    periods: {},
  };
}

function currentButtonWeek(entry: CharacterEntry, nowMono: number): ApplausePeriodAuthority | undefined {
  return entry.buttonWeek && entry.buttonWeek.boundaryDeadlineMono > nowMono
    ? entry.buttonWeek
    : undefined;
}

function parseAgeMs(value: string | null): number {
  if (!value || !/^\d+$/.test(value.trim())) return 0;
  const seconds = Number(value.trim());
  if (!Number.isSafeInteger(seconds) || seconds < 0) return 0;
  return Math.min(Number.MAX_SAFE_INTEGER, seconds * 1000);
}

function responseCacheAgeMs(response: Response): number {
  const cdnAgeMs = parseAgeMs(response.headers.get('Age'));
  const originAgeMs = parseAgeMs(response.headers.get(APPLAUSE_ORIGIN_AGE_HEADER));
  return originAgeMs > Number.MAX_SAFE_INTEGER - cdnAgeMs
    ? Number.MAX_SAFE_INTEGER
    : originAgeMs + cdnAgeMs;
}

function responseDateUpperBoundMs(value: string | null | undefined): number | undefined {
  if (!value) return undefined;
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return undefined;
  return parsed + HTTP_DATE_PRECISION_MS - 1;
}

function computeFreshness(
  timestamp: string,
  cacheAgeMs: number,
  periods: Partial<ApplausePeriods> | undefined,
  env: ClockedEnvironment,
  options: FreshnessOptions,
): Freshness | null {
  const authorityAtMs = parseCanonicalIsoTimestamp(timestamp);
  if (authorityAtMs === null) return null;
  const receiptWallMs = env.wallNow();
  const receiptMono = env.monoNow();
  const responseWallUpperBoundMs = responseDateUpperBoundMs(options.responseDate);
  const comparableWallMs = responseWallUpperBoundMs
    ?? (Number.isFinite(receiptWallMs)
      ? receiptWallMs + HTTP_DATE_PRECISION_MS - 1
      : undefined);
  if (
    options.rejectFutureTimestamp
    && comparableWallMs !== undefined
    && authorityAtMs > comparableWallMs
  ) return null;
  // The server-controlled Date upper bound prevents sub-second cross-machine
  // skew from looking like a future authority. Keep the client wall age as an
  // independent conservative signal, while Date and Age/origin-age cover the
  // response and shared-cache clocks respectively.
  const clientWallAgeMs = Number.isFinite(receiptWallMs) && receiptWallMs >= authorityAtMs
    ? receiptWallMs - authorityAtMs
    : 0;
  const responseWallAgeMs = responseWallUpperBoundMs !== undefined
    && responseWallUpperBoundMs >= authorityAtMs
    ? responseWallUpperBoundMs - authorityAtMs
    : 0;
  const wallAgeMs = Math.max(clientWallAgeMs, responseWallAgeMs);
  const observedAgeMs = Math.max(cacheAgeMs, wallAgeMs);
  const remainingMs = (options.budgetMs ?? APPLAUSE_FULL_CHAIN_FRESH_MS) - observedAgeMs;
  if (remainingMs <= 0) return null;
  const serverAtReceiptMs = authorityAtMs + observedAgeMs;
  const periodDeadlinesMono = Object.fromEntries(APPLAUSE_PERIOD_KEYS.map((period) => {
    const periodId = periods?.[period];
    const endMs = periodId ? getApplausePeriodEndMs(period, periodId) : null;
    const periodRemainingMs = endMs === null ? 0 : Math.max(0, endMs - serverAtReceiptMs);
    return [period, receiptMono + Math.min(remainingMs, periodRemainingMs)];
  })) as Record<ApplausePeriodKey, number>;
  const periodBoundaryDeadlinesMono = Object.fromEntries(APPLAUSE_PERIOD_KEYS.map((period) => {
    const periodId = periods?.[period];
    const endMs = periodId ? getApplausePeriodEndMs(period, periodId) : null;
    const periodRemainingMs = endMs === null ? 0 : Math.max(0, endMs - serverAtReceiptMs);
    return [period, receiptMono + periodRemainingMs];
  })) as Record<ApplausePeriodKey, number>;
  return {
    authorityAtMs,
    serverAtReceiptMs,
    totalDeadlineMono: receiptMono + remainingMs,
    periodDeadlinesMono,
    periodBoundaryDeadlinesMono,
  };
}

function safeJson(response: Response): Effect.Effect<unknown> {
  return portStep(() => response.json()).pipe(
    // A truncated, aborted or non-JSON body reads as null, which every caller already handles as
    // an unreadable response (a write becomes applauseUnconfirmed); the server records the request itself.
    Effect.orElseSucceed(() => null),
  );
}

function retryAfterSeconds(
  response: Response,
  fallback: number,
  wallNowMs: number,
  maximum: number,
): number {
  const raw = response.headers.get('Retry-After')?.trim();
  let seconds = Number.NaN;
  if (raw && /^\d+$/.test(raw)) {
    seconds = Number(raw);
  } else if (raw) {
    const at = Date.parse(raw);
    if (Number.isFinite(at)) seconds = Math.ceil((at - wallNowMs) / 1000);
  }
  if (!Number.isFinite(seconds) || seconds <= 0) return fallback;
  return Math.min(maximum, Math.ceil(seconds));
}

const ACTION_FAILURE_KEYS: ReadonlySet<string> = new Set<ApplauseActionFailureKey>([
  'applauseFailed',
  'applauseUnconfirmed',
  'applauseTooFast',
  'dailyApplauseExhausted',
  'characterDailyApplauseExhausted',
]);

function isActionFailureKey(key: string): key is ApplauseActionFailureKey {
  return ACTION_FAILURE_KEYS.has(key);
}

/** How a write that settled after a cooldown abandoned it failed. */
function abandonedWriteFailure(status: number): ApplauseActionFailureKey {
  if (status === 429) return 'applauseTooFast';
  // A 5xx does not prove that the script did not commit the batch.
  return status >= 500 ? 'applauseUnconfirmed' : 'applauseFailed';
}

function batchWrites(batch: PendingBatch): ApplauseWriteRef[] {
  return batch.increments.map(({ characterId }) => ({ characterId, sequence: batch.sequence }));
}

function isServiceStatus(status: number): boolean {
  return status === 403 || status === 503 || status >= 500;
}

function addSafely(base: number | undefined, delta: number): number | undefined {
  if (base === undefined) return undefined;
  const result = base + delta;
  return Number.isSafeInteger(result) ? result : Number.MAX_SAFE_INTEGER;
}

function mergeWeeklyCounts(
  incoming: ReadonlyMap<number, number>,
  current: ReadonlyMap<number, number> | undefined,
): ReadonlyMap<number, number> {
  if (!current) return incoming;
  const merged = new Map<number, number>();
  for (const characterId of new Set([...incoming.keys(), ...current.keys()])) {
    merged.set(
      characterId,
      Math.max(incoming.get(characterId) ?? 0, current.get(characterId) ?? 0),
    );
  }
  return merged;
}

export class ApplauseStore implements ApplauseStorePort {
  private readonly entries = new Map<number, CharacterEntry>();
  private readonly characterListeners = new Map<number, Set<() => void>>();
  private readonly globalListeners = new Set<() => void>();
  private readonly weeklyRankingListeners = new Set<() => void>();
  private readonly rankingListeners = new Set<() => void>();
  private readonly quotaListeners = new Set<() => void>();
  private readonly actionFailureListeners = new Set<(failure: ApplauseActionFailure) => void>();
  /** A broken listener throws on every failure, so the store reports it once. */
  private actionFailureListenerDefectReported = false;
  /** Advanced each time a batch is sealed; pending applause belongs to the current value. */
  private writeSequence = 1;
  /** Writes a service cooldown stopped tracking; their outcome is still reported when they settle. */
  private readonly writesAbandonedByCooldown = new WeakSet<PendingBatch>();
  private readonly characterSnapshotCache = new Map<number, ApplauseCharacterSnapshot>();
  private globalSnapshotCache?: ApplauseGlobalSnapshot;
  private quotaSnapshotCache?: ApplauseQuotaSnapshot;
  private readonly characterQuotaSnapshotCache = new Map<number, ApplauseQuotaSnapshot>();
  private weeklyRankingSnapshot: ApplauseWeeklyRankingSnapshot = {
    state: 'idle',
    refreshing: false,
  };
  private rankingSnapshot: ApplauseRankingSnapshot = {
    state: 'idle',
    refreshing: false,
  };
  private weeklyRequest?: Promise<void>;
  private rankingRequest?: Promise<void>;
  private weeklyConsumerCount = 0;
  private weeklyBoundaryRefreshPending = false;
  private readonly idleTimer: TimerSlot;
  private readonly maxTimer: TimerSlot;
  private readonly cooldownTimer: TimerSlot;
  private readonly weekBoundaryTimer: TimerSlot;
  private readonly quotaResetTimer: TimerSlot;
  private readonly env: ClockedEnvironment;
  private firstPendingMono?: number;
  private lastClickMono?: number;
  private cursorAfterId?: number;
  private singleCharacterBatch?: SingleCharacterBatch;
  private longPressSequence = 0;
  private activeLongPressId?: number;
  private readonly longPressSessions = new Map<number, LongPressSessionState>();
  private immediateDrainRequested = false;
  /**
   * Transport single-flight handle: set for the lifetime of a live POST fetch.
   * Must NOT be cleared by optimistic wipe / service cooldown — only when the
   * network call settles — so drain/keepalive never stack a second POST.
   * Optimistic entry.inFlight ownership is separate and generation-gated.
   */
  private networkWriteOutstanding?: PendingBatch;
  private networkGeneration = 0;
  private hiddenEpochFlushed = false;
  private lifecycleCleanup?: () => void;
  private writeDisabledUntilMono = 0;
  private readDisabledUntilMono = 0;
  private notice?: ApplauseNotice;
  private noticeSequence = 0;
  private lastNotice?: { message: ApplauseNotice['message']; atMono: number };
  private quotaRequest?: QuotaRequestMarker;
  private localQuota?: ApplauseQuotaAuthority;
  private localQuotaFresh = false;
  private broadcastQuota?: ApplauseQuotaAuthority;
  private readonly characterQuotaRequests = new Map<number, QuotaRequestMarker>();
  private readonly localCharacterQuotas = new Map<number, ApplauseCharacterQuotaAuthority>();
  private readonly freshCharacterQuotaIds = new Set<number>();
  private readonly broadcastCharacterQuotas = new Map<number, ApplauseCharacterQuotaAuthority>();
  private activeQuotaDayId?: string;
  private quotaResetAtEpochMs?: number;
  private quotaResetDeadlineMono?: number;
  private expiredQuotaThroughDayId?: string;
  private quotaPending = 0;
  private quotaInFlight = 0;
  private hasReceivedLocalQuota = false;
  private quotaRequestPromise?: Promise<ApplauseQuotaPrefetchResult>;
  private readonly characterQuotaRequestPromises = new Map<
    number,
    Promise<ApplauseQuotaPrefetchResult>
  >();
  private quotaChannel?: ApplauseBroadcastChannel;
  private readonly quotaStorage?: ApplauseSessionStorage;
  private authorizationId?: string;
  private authorizationFetch: ApplauseAuthorizationBinding['fetch'];
  private authorizationPersistence: ApplauseAuthorizationBinding['persistence'] = 'memory-only';
  private restoredQuotaSession?: ApplauseQuotaSessionRecord;

  /** `runner` applies when the environment names none, as for the default environment. */
  constructor(environment: ApplauseClientEnvironment = defaultEnvironment, runner?: EffectRunner) {
    const env = withClocks(environment.runner || !runner ? environment : { ...environment, runner });
    this.env = env;
    // The timers live as long as the store; lifecycle cleanup clears each slot.
    const timers = createLifetime(env.runner);
    this.idleTimer = timers.slot();
    this.maxTimer = timers.slot();
    this.cooldownTimer = timers.slot();
    this.weekBoundaryTimer = timers.slot();
    this.quotaResetTimer = timers.slot();
    this.quotaStorage = env.sessionStorage;
    this.authorizationFetch = env.fetch;
    this.restoreQuotaSession();
  }

  getMonoNow = (): number => this.env.monoNow();

  private entry(characterId: number): CharacterEntry {
    let entry = this.entries.get(characterId);
    if (!entry) {
      entry = emptyEntry();
      this.entries.set(characterId, entry);
    }
    return entry;
  }

  private heldLongPressForCharacter(characterId: number): number {
    let held = 0;
    for (const session of this.longPressSessions.values()) {
      if (session.characterId === characterId) held += session.held;
    }
    return held;
  }

  private hasWriteSessionForCharacter(characterId: number): boolean {
    return Boolean(
      this.authorizationId
      && getActiveApplauseCharacterById(characterId)
    );
  }

  private canWriteCharacter(characterId: number): boolean {
    return this.hasWriteSessionForCharacter(characterId)
      && !this.isWriteDisabled()
      && !this.characterQuotaIsExhausted(characterId);
  }

  private projectedCharacterCount(characterId: number): number {
    const entry = this.entry(characterId);
    return (currentButtonWeek(entry, this.env.monoNow())?.value ?? 0)
      + entry.pending
      + entry.inFlight
      + this.heldLongPressForCharacter(characterId);
  }

  private removeQuotaSession(): void {
    try {
      this.quotaStorage?.removeItem(APPLAUSE_QUOTA_STORAGE_KEY);
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Session Storage is refused in private mode and storage-partitioned frames; the quota record only dedupes requests and restores the UI.
    } catch {
      // Storage is a best-effort request dedupe and UI restoration layer.
    }
  }

  private restoreQuotaSession(): void {
    let raw: string | null = null;
    try {
      raw = this.quotaStorage?.getItem(APPLAUSE_QUOTA_STORAGE_KEY) ?? null;
    } catch {
      return;
    }
    if (!raw) return;
    const record = parseApplauseQuotaSessionRecord(raw, this.env.wallNow());
    if (!record) {
      this.removeQuotaSession();
      return;
    }
    this.restoredQuotaSession = record;
  }

  private applyRestoredQuotaSession(record: ApplauseQuotaSessionRecord): void {
    const remainingMs = Math.max(0, record.request.resetAtEpochMs - this.env.wallNow());
    const resetDeadlineMono = this.env.monoNow() + remainingMs;
    this.quotaRequest = { ...record.request };
    this.quotaResetAtEpochMs = record.request.resetAtEpochMs;
    this.quotaResetDeadlineMono = resetDeadlineMono;
    const restoredServerDayId = record.localSnapshot?.dayId
      ?? record.characters.find((character) => character.localSnapshot)?.localSnapshot?.dayId;
    if (restoredServerDayId) this.activeQuotaDayId = restoredServerDayId;
    if (record.localSnapshot) {
      this.localQuota = {
        ...record.localSnapshot,
        resetDeadlineMono,
      };
      this.localQuotaFresh = true;
      this.hasReceivedLocalQuota = true;
    }
    for (const character of record.characters) {
      this.characterQuotaRequests.set(character.characterId, { ...character.request });
      if (!character.localSnapshot) continue;
      this.localCharacterQuotas.set(character.characterId, {
        ...character.localSnapshot,
        resetDeadlineMono,
      });
      this.freshCharacterQuotaIds.add(character.characterId);
    }
  }

  private persistQuotaSession(): void {
    if (
      !this.quotaRequest
      || !this.authorizationId
      || this.authorizationPersistence !== 'session'
      || !isAuthSessionKey(this.authorizationId)
    ) {
      this.removeQuotaSession();
      return;
    }
    const localSnapshot = this.localQuota
      && this.hasReceivedLocalQuota
      && this.localQuotaFresh
      ? quotaAuthorityToValue(this.localQuota)
      : undefined;
    const record: ApplauseQuotaSessionRecord = {
      sessionKey: this.authorizationId,
      request: {
        ...this.quotaRequest,
        hasLocalAuthority: Boolean(localSnapshot),
      },
      ...(localSnapshot ? { localSnapshot } : {}),
      characters: Array.from(this.characterQuotaRequests, ([characterId, request]) => {
        const authority = this.localCharacterQuotas.get(characterId);
        const localCharacterSnapshot = authority
          && this.freshCharacterQuotaIds.has(characterId)
          ? characterQuotaAuthorityToValue(authority)
          : undefined;
        return {
          characterId,
          request: {
            ...request,
            hasLocalAuthority: Boolean(localCharacterSnapshot),
          },
          ...(localCharacterSnapshot ? { localSnapshot: localCharacterSnapshot } : {}),
        };
      }).sort((left, right) => left.characterId - right.characterId),
    };
    this.quotaRequest = { ...record.request };
    try {
      this.quotaStorage?.setItem(
        APPLAUSE_QUOTA_STORAGE_KEY,
        encodeApplauseQuotaSessionRecord(record),
      );
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Two expected failures keep the last stored record: Session Storage refused (private mode, partitioned frames, quota), and a record the codec rejects while a new day's account window lands before the character windows follow; the in-memory marker still dedupes this page's requests and the next write stores the settled record.
    } catch {
      // Keep the in-memory marker when storage is unavailable.
    }
  }

  private clearQuotaState(clearExpiredBoundary: boolean): void {
    this.clearQuotaResetTimer();
    this.quotaRequest = undefined;
    this.quotaRequestPromise = undefined;
    this.characterQuotaRequests.clear();
    this.characterQuotaRequestPromises.clear();
    this.localQuota = undefined;
    this.localQuotaFresh = false;
    this.broadcastQuota = undefined;
    this.localCharacterQuotas.clear();
    this.freshCharacterQuotaIds.clear();
    this.broadcastCharacterQuotas.clear();
    this.activeQuotaDayId = undefined;
    this.quotaResetAtEpochMs = undefined;
    this.quotaResetDeadlineMono = undefined;
    if (clearExpiredBoundary) this.expiredQuotaThroughDayId = undefined;
    this.hasReceivedLocalQuota = false;
    this.quotaPending = 0;
    this.quotaInFlight = 0;
    this.singleCharacterBatch = undefined;
    this.removeQuotaSession();
    this.quotaSnapshotCache = undefined;
    this.characterQuotaSnapshotCache.clear();
    this.globalSnapshotCache = undefined;
    this.characterSnapshotCache.clear();
  }

  private resetQuotaForAuthChange(notify: boolean): void {
    this.clearQuotaState(true);
    if (notify) {
      this.notifyQuota();
      this.notifyGlobal();
    }
  }

  private refreshWeeklyAfterAuthChange(): void {
    if (this.weeklyConsumerCount === 0) return;

    const pendingRequest = this.weeklyRequest;
    if (!pendingRequest) {
      void this.ensureWeeklyRanking();
      return;
    }

    // Auth binding invalidates the request generation used by the current read,
    // even though weekly ranking data is public. Once that request settles, let
    // the still-mounted Gallery consumer establish a fresh public snapshot.
    void runPromise(Effect.andThen(awaitPort(pendingRequest), Effect.sync(() => {
      if (this.weeklyConsumerCount === 0) return;
      if (this.weeklyRankingSnapshot.refreshing) {
        this.publishWeeklyRanking({ ...this.weeklyRankingSnapshot, refreshing: false });
      }
      void this.ensureWeeklyRanking();
    })));
  }

  bindAuthorization = (binding?: ApplauseAuthorizationBinding): void => {
    const normalized = binding?.authorizationId.trim() || undefined;
    const nextFetch = binding?.fetch ?? this.env.fetch;
    const nextPersistence = binding?.persistence ?? 'memory-only';
    if (
      normalized === this.authorizationId
      && nextFetch === this.authorizationFetch
      && nextPersistence === this.authorizationPersistence
    ) return;
    this.clearAllOptimistic(true);
    const restored = this.restoredQuotaSession;
    this.restoredQuotaSession = undefined;
    this.resetQuotaForAuthChange(false);
    this.authorizationId = normalized;
    this.authorizationFetch = nextFetch;
    this.authorizationPersistence = nextPersistence;
    if (
      normalized
      && nextPersistence === 'session'
      && restored?.sessionKey === normalized
    ) {
      this.applyRestoredQuotaSession(restored);
      this.scheduleQuotaReset();
    }
    this.notifyQuota();
    this.notifyGlobal();
    this.refreshWeeklyAfterAuthChange();
  };

  bindAuthSession = (sessionKey?: string): void => {
    const normalized = isAuthSessionKey(sessionKey) ? sessionKey : undefined;
    this.bindAuthorization(normalized
      ? {
          authorizationId: normalized,
          fetch: this.env.fetch,
          persistence: 'session',
        }
      : undefined);
  };

  private quotaIsExhausted(): boolean {
    return Boolean(
      this.localQuota
      && this.localQuota.dayId === this.activeQuotaDayId
      && this.localQuota.remaining === 0
      && (this.quotaResetDeadlineMono ?? 0) > this.env.monoNow(),
    );
  }

  private characterQuotaIsExhausted(characterId: number): boolean {
    const quota = this.localCharacterQuotas.get(characterId);
    return Boolean(
      quota
      && quota.dayId === this.activeQuotaDayId
      && quota.remaining === 0
      && (this.quotaResetDeadlineMono ?? 0) > this.env.monoNow(),
    );
  }

  private anyQuotaIsExhausted(): boolean {
    if (this.quotaIsExhausted()) return true;
    for (const characterId of this.localCharacterQuotas.keys()) {
      if (this.characterQuotaIsExhausted(characterId)) return true;
    }
    return false;
  }

  private notifyQuota(): void {
    this.quotaSnapshotCache = undefined;
    this.characterQuotaSnapshotCache.clear();
    this.quotaListeners.forEach((listener) => listener());
  }

  private clearQuotaResetTimer(): void {
    this.quotaResetTimer.clear();
  }

  private scheduleQuotaReset(): void {
    this.clearQuotaResetTimer();
    const deadline = this.quotaResetDeadlineMono;
    if (deadline === undefined) return;
    const now = this.env.monoNow();
    if (deadline <= now) {
      this.expireQuotaIfNeeded(true);
      return;
    }
    this.quotaResetTimer.arm(deadline - now, () => {
      this.expireQuotaIfNeeded(true);
    });
  }

  private expireQuotaIfNeeded(notify: boolean): boolean {
    const deadline = this.quotaResetDeadlineMono;
    if (deadline === undefined || deadline > this.env.monoNow()) return false;
    const availabilityChanged = Boolean(
      (
        this.localQuota
        && this.localQuota.dayId === this.activeQuotaDayId
        && this.localQuota.remaining === 0
      )
      || Array.from(this.localCharacterQuotas.values()).some(
        (quota) => quota.dayId === this.activeQuotaDayId && quota.remaining === 0,
      ),
    );
    if (
      this.activeQuotaDayId
      && (!this.expiredQuotaThroughDayId || this.activeQuotaDayId > this.expiredQuotaThroughDayId)
    ) {
      this.expiredQuotaThroughDayId = this.activeQuotaDayId;
    }
    this.clearQuotaState(false);
    if (notify) {
      this.notifyQuota();
      if (availabilityChanged) this.notifyGlobal();
    }
    return true;
  }

  private prepareQuotaDay(authority: Pick<
    ApplauseQuotaAuthority,
    'dayId' | 'resetAtEpochMs' | 'resetDeadlineMono'
  >): 'rejected' | 'same' | 'advanced' {
    if (
      this.expiredQuotaThroughDayId
      && authority.dayId <= this.expiredQuotaThroughDayId
    ) return 'rejected';
    if (this.activeQuotaDayId && authority.dayId < this.activeQuotaDayId) return 'rejected';
    if (this.activeQuotaDayId === authority.dayId) {
      this.quotaResetAtEpochMs = Math.min(
        this.quotaResetAtEpochMs ?? authority.resetAtEpochMs,
        authority.resetAtEpochMs,
      );
      this.quotaResetDeadlineMono = Math.min(
        this.quotaResetDeadlineMono ?? authority.resetDeadlineMono,
        authority.resetDeadlineMono,
      );
      return 'same';
    }

    const hadActiveServerDay = this.activeQuotaDayId !== undefined;
    if (hadActiveServerDay) {
      this.quotaRequest = undefined;
      this.quotaRequestPromise = undefined;
      this.characterQuotaRequests.clear();
      this.characterQuotaRequestPromises.clear();
      this.removeQuotaSession();
    }
    this.localQuota = undefined;
    this.localQuotaFresh = false;
    this.broadcastQuota = undefined;
    this.localCharacterQuotas.clear();
    this.freshCharacterQuotaIds.clear();
    this.broadcastCharacterQuotas.clear();
    this.hasReceivedLocalQuota = false;
    // A client-clock request marker is not a server day. The first valid local
    // response adopts its day without losing clicks that were already queued
    // alongside that request. Only a later server-derived day transition clears
    // quota-only optimistic projection from the ended day.
    if (hadActiveServerDay) {
      this.quotaPending = 0;
      this.quotaInFlight = 0;
    }
    this.activeQuotaDayId = authority.dayId;
    this.quotaResetAtEpochMs = authority.resetAtEpochMs;
    this.quotaResetDeadlineMono = authority.resetDeadlineMono;
    return 'advanced';
  }

  private accountQuotaValueSnapshot(): ApplauseQuotaSnapshot {
    const local = this.localQuota?.dayId === this.activeQuotaDayId
      ? this.localQuota
      : undefined;
    const hint = this.broadcastQuota?.dayId === this.activeQuotaDayId
      ? this.broadcastQuota
      : undefined;
    const hasQuotaValue = Boolean(local || hint);
    const baseRemaining = local?.remaining ?? hint?.remaining ?? APPLAUSE_DAILY_QUOTA_THRESHOLD;
    const remaining = hasQuotaValue
      ? Math.max(0, baseRemaining - this.quotaPending - this.quotaInFlight)
      : APPLAUSE_DAILY_QUOTA_THRESHOLD;
    const state = local?.remaining === 0
      ? 'exhausted'
      : local
        ? this.localQuotaFresh ? 'authoritative' : 'stale'
        : hint
          ? 'provisional'
          : 'unknown';
    return Object.freeze({
      state,
      limit: APPLAUSE_DAILY_QUOTA_THRESHOLD,
      remaining,
      ...(local ? { baseRemaining: local.remaining } : {}),
      pending: this.quotaPending,
      inFlight: this.quotaInFlight,
      dayId: this.activeQuotaDayId,
      resetAtEpochMs: this.activeQuotaDayId === undefined
        ? undefined
        : this.quotaResetAtEpochMs,
      hasLocalAuthority: Boolean(local),
      effectiveRemaining: remaining,
      limitingDimension: 'account',
    });
  }

  private quotaValueSnapshot(characterId: number): ApplauseQuotaSnapshot {
    const account = this.accountQuotaValueSnapshot();
    const local = this.localCharacterQuotas.get(characterId)?.dayId === this.activeQuotaDayId
      ? this.localCharacterQuotas.get(characterId)
      : undefined;
    const hint = this.broadcastCharacterQuotas.get(characterId)?.dayId === this.activeQuotaDayId
      ? this.broadcastCharacterQuotas.get(characterId)
      : undefined;
    const hasQuotaValue = Boolean(local || hint);
    const baseRemaining = local?.remaining
      ?? hint?.remaining
      ?? APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD;
    const entry = this.entry(characterId);
    const pending = entry.pending + this.heldLongPressForCharacter(characterId);
    const inFlight = entry.inFlight;
    const remaining = hasQuotaValue
      ? Math.max(0, baseRemaining - pending - inFlight)
      : APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD;
    const state = local?.remaining === 0
      ? 'exhausted'
      : local
        ? this.freshCharacterQuotaIds.has(characterId) ? 'authoritative' : 'stale'
        : hint
          ? 'provisional'
          : 'unknown';
    const character = Object.freeze({
      characterId,
      state,
      limit: APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
      remaining,
      ...(local ? { baseRemaining: local.remaining } : {}),
      pending,
      inFlight,
      dayId: this.activeQuotaDayId,
      resetAtEpochMs: this.activeQuotaDayId === undefined
        ? undefined
        : this.quotaResetAtEpochMs,
      hasLocalAuthority: Boolean(local),
    });
    const limitingDimension = character.remaining <= account.remaining
      ? 'character'
      : 'account';
    return Object.freeze({
      ...account,
      character,
      effectiveRemaining: Math.min(account.remaining, character.remaining),
      limitingDimension,
    });
  }

  subscribeCharacter = (characterId: number, listener: () => void): (() => void) => {
    let listeners = this.characterListeners.get(characterId);
    if (!listeners) {
      listeners = new Set();
      this.characterListeners.set(characterId, listeners);
    }
    listeners.add(listener);
    return () => {
      listeners?.delete(listener);
      if (listeners?.size === 0) this.characterListeners.delete(characterId);
    };
  };

  subscribeGlobal = (listener: () => void): (() => void) => {
    this.globalListeners.add(listener);
    return () => this.globalListeners.delete(listener);
  };

  subscribeWeeklyRanking = (listener: () => void): (() => void) => {
    this.weeklyRankingListeners.add(listener);
    return () => this.weeklyRankingListeners.delete(listener);
  };

  subscribeRanking = (listener: () => void): (() => void) => {
    this.rankingListeners.add(listener);
    return () => this.rankingListeners.delete(listener);
  };

  subscribeQuota = (listener: () => void): (() => void) => {
    this.quotaListeners.add(listener);
    return () => this.quotaListeners.delete(listener);
  };

  currentWriteSequence = (): number => this.writeSequence;

  subscribeActionFailures = (listener: (failure: ApplauseActionFailure) => void): (() => void) => {
    this.actionFailureListeners.add(listener);
    return () => this.actionFailureListeners.delete(listener);
  };

  getWeeklyRankingSnapshot = (): ApplauseWeeklyRankingSnapshot => this.weeklyRankingSnapshot;

  getRankingSnapshot = (): ApplauseRankingSnapshot => this.rankingSnapshot;

  getQuotaSnapshot = (characterId?: number): ApplauseQuotaSnapshot => {
    this.expireQuotaIfNeeded(false);
    if (characterId === undefined) {
      this.quotaSnapshotCache ??= this.accountQuotaValueSnapshot();
      return this.quotaSnapshotCache;
    }
    const cached = this.characterQuotaSnapshotCache.get(characterId);
    if (cached) return cached;
    const snapshot = this.quotaValueSnapshot(characterId);
    this.characterQuotaSnapshotCache.set(characterId, snapshot);
    return snapshot;
  };

  getCharacterSnapshot = (characterId: number): ApplauseCharacterSnapshot => {
    this.expireQuotaIfNeeded(false);
    const cached = this.characterSnapshotCache.get(characterId);
    if (cached) return cached;
    const entry = this.entry(characterId);
    const now = this.env.monoNow();
    const buttonWeek = currentButtonWeek(entry, now);
    const optimisticDelta = entry.pending
      + entry.inFlight
      + this.heldLongPressForCharacter(characterId);
    const snapshot: ApplauseCharacterSnapshot = {
      characterId,
      confirmedWeek: buttonWeek?.value,
      weekId: buttonWeek?.periodId,
      optimisticDelta,
      displayWeek: addSafely(buttonWeek?.value, optimisticDelta),
      readState: entry.readState,
      quotaExhausted: this.quotaIsExhausted() || this.characterQuotaIsExhausted(characterId),
      writeDisabled: this.isTransportWriteDisabled(),
      writeDisabledUntilMono: this.writeDisabledUntilMono,
      statsTotal: entry.statsTotal ? { ...entry.statsTotal } : undefined,
      periods: Object.fromEntries(Object.entries(entry.periods).map(([period, value]) => [
        period,
        value ? { ...value } : value,
      ])),
    };
    this.characterSnapshotCache.set(characterId, snapshot);
    return snapshot;
  };

  getGlobalSnapshot = (): ApplauseGlobalSnapshot => {
    this.expireQuotaIfNeeded(false);
    if (this.globalSnapshotCache) return this.globalSnapshotCache;
    this.globalSnapshotCache = {
      writeDisabled: this.isTransportWriteDisabled(),
      writeDisabledUntilMono: this.writeDisabledUntilMono,
      readDisabled: this.isReadDisabled(),
      readDisabledUntilMono: this.readDisabledUntilMono,
      notice: this.notice,
    };
    return this.globalSnapshotCache;
  };

  private notifyCharacter(characterId: number): void {
    this.characterSnapshotCache.delete(characterId);
    this.characterListeners.get(characterId)?.forEach((listener) => listener());
  }

  private notifyGlobal(): void {
    this.globalSnapshotCache = undefined;
    this.characterSnapshotCache.clear();
    this.globalListeners.forEach((listener) => listener());
    for (const characterId of this.characterListeners.keys()) {
      this.characterListeners.get(characterId)?.forEach((listener) => listener());
    }
  }

  private publishWeeklyRanking(snapshot: ApplauseWeeklyRankingSnapshot): void {
    this.weeklyRankingSnapshot = Object.freeze(snapshot);
    this.weeklyRankingListeners.forEach((listener) => listener());
  }

  private publishRanking(snapshot: ApplauseRankingSnapshot): void {
    this.rankingSnapshot = Object.freeze(snapshot);
    this.rankingListeners.forEach((listener) => listener());
  }

  private isWriteDisabled(): boolean {
    this.expireQuotaIfNeeded(false);
    return this.isTransportWriteDisabled() || this.quotaIsExhausted();
  }

  private isTransportWriteDisabled(): boolean {
    return this.env.monoNow() < this.writeDisabledUntilMono;
  }

  private isReadDisabled(): boolean {
    return this.env.monoNow() < this.readDisabledUntilMono;
  }

  /**
   * Shows a notice, deduplicated within a short window. `writes` marks it as
   * the outcome of that applause, which is reported every time.
   */
  private emitNotice(
    messageKey: NonNullable<ApplauseNotice['messageKey']>,
    writes?: readonly ApplauseWriteRef[],
  ): void {
    const message = translate(messages, DEFAULT_LOCALE, messageKey);
    if (writes !== undefined && isActionFailureKey(messageKey)) {
      this.reportActionFailure(messageKey, writes);
    }
    const now = this.env.monoNow();
    if (this.lastNotice?.message === message && now - this.lastNotice.atMono < NOTICE_DEDUPE_MS) return;
    this.lastNotice = { message, atMono: now };
    this.noticeSequence += 1;
    this.notice = { id: this.noticeSequence, message, messageKey };
    this.notifyGlobal();
  }

  private scheduleCooldownNotification(): void {
    this.cooldownTimer.clear();
    const now = this.env.monoNow();
    const futureDeadlines = [this.writeDisabledUntilMono, this.readDisabledUntilMono]
      .filter((deadline) => deadline > now);
    if (futureDeadlines.length === 0) {
      this.notifyGlobal();
      return;
    }
    const deadline = Math.min(...futureDeadlines);
    this.cooldownTimer.arm(Math.max(0, deadline - now), () => {
      this.scheduleCooldownNotification();
    });
  }

  private setReadCooldown(seconds: number): void {
    this.readDisabledUntilMono = Math.max(
      this.readDisabledUntilMono,
      this.env.monoNow() + seconds * 1000,
    );
    this.scheduleCooldownNotification();
    this.notifyGlobal();
  }

  private setWriteCooldown(seconds: number): void {
    this.writeDisabledUntilMono = Math.max(
      this.writeDisabledUntilMono,
      this.env.monoNow() + seconds * 1000,
    );
    this.scheduleCooldownNotification();
    this.notifyGlobal();
  }

  private clearSchedulerTimers(): void {
    this.idleTimer.clear();
    this.maxTimer.clear();
  }

  private clearAllOptimistic(invalidateNetwork: boolean): void {
    this.clearSchedulerTimers();
    this.firstPendingMono = undefined;
    this.lastClickMono = undefined;
    const quotaChanged = this.quotaPending > 0 || this.quotaInFlight > 0;
    this.quotaPending = 0;
    this.quotaInFlight = 0;
    const affectedCharacters = new Set<number>();
    for (const [characterId, entry] of this.entries) {
      if (entry.pending > 0 || entry.inFlight > 0 || entry.deferredWeek) {
        affectedCharacters.add(characterId);
      }
    }
    for (const session of this.longPressSessions.values()) {
      if (session.held > 0) affectedCharacters.add(session.characterId);
    }
    this.longPressSessions.clear();
    this.activeLongPressId = undefined;
    this.singleCharacterBatch = undefined;
    this.immediateDrainRequested = false;
    for (const characterId of affectedCharacters) {
      this.transitionCharacter(characterId, (current) => {
        current.pending = 0;
        current.inFlight = 0;
      });
    }
    // Intentionally leave networkWriteOutstanding: a live fetch must still
    // occupy the single-flight slot until it settles (spec: at most one POST).
    if (invalidateNetwork) this.networkGeneration += 1;
    if (quotaChanged) this.notifyQuota();
  }

  private handleUnauthorized(): void {
    this.bindAuthSession(undefined);
    announceApplauseAuthRequired();
  }

  /** Reports applause that did not complete, without a notice of its own. */
  private reportActionFailure(
    messageKey: ApplauseActionFailureKey,
    writes: readonly ApplauseWriteRef[],
  ): void {
    if (writes.length === 0) return;
    const unique = new Map(writes.map((write) => [`${write.characterId}:${write.sequence}`, write]));
    const failure: ApplauseActionFailure = {
      messageKey,
      message: translate(messages, DEFAULT_LOCALE, messageKey),
      writes: [...unique.values()],
    };
    for (const listener of [...this.actionFailureListeners]) {
      try {
        listener(failure);
      } catch (error) {
        // A failure observer cannot change the store's outcome or stop the
        // other observers, so its own failure goes to the page's handler.
        if (!this.actionFailureListenerDefectReported) {
          this.actionFailureListenerDefectReported = true;
          reportDefect(new Error('Applause action failure listener threw', { cause: error }));
        }
      }
    }
  }

  /** Applause not yet sent, which a reset discards; it may share characters with a sent batch. */
  private unsentWrites(): ApplauseWriteRef[] {
    const unsent = new Set(this.pendingCharacterIds());
    for (const session of this.longPressSessions.values()) {
      if (session.held > 0) unsent.add(session.characterId);
    }
    return this.currentWrites([...unsent]);
  }

  /** Applause accepted under the current write sequence. */
  private currentWrites(characterIds: readonly number[]): ApplauseWriteRef[] {
    return characterIds.map((characterId) => ({ characterId, sequence: this.writeSequence }));
  }

  private enterServiceCooldown(
    noticeMessage: NonNullable<ApplauseNotice['messageKey']>,
    retryAfterSeconds = SERVICE_COOLDOWN_SECONDS,
    writes?: readonly ApplauseWriteRef[],
  ): void {
    const seconds = Math.min(
      SERVICE_COOLDOWN_SECONDS,
      Math.max(1, retryAfterSeconds),
    );
    // A cooldown started by a read discards applause the host was told it accepted.
    const unsent = this.unsentWrites();
    const outstanding = this.networkWriteOutstanding;
    if (outstanding && outstanding.generation === this.networkGeneration) {
      this.writesAbandonedByCooldown.add(outstanding);
    }
    this.clearAllOptimistic(true);
    this.readDisabledUntilMono = Math.max(
      this.readDisabledUntilMono,
      this.env.monoNow() + seconds * 1000,
    );
    this.setWriteCooldown(seconds);
    this.markWeeklyReadFailed();
    this.markRankingReadFailed();
    this.emitNotice(noticeMessage, writes);
    this.reportActionFailure('applauseFailed', unsent);
  }

  /** Reports a failed outcome for a write a cooldown abandoned while it was outstanding. */
  private reportAbandonedWrite(batch: PendingBatch, messageKey: ApplauseActionFailureKey): void {
    if (!this.writesAbandonedByCooldown.delete(batch)) return;
    this.reportActionFailure(messageKey, batchWrites(batch));
  }

  private serviceCooldownSeconds(response: Response): number {
    return retryAfterSeconds(
      response,
      SERVICE_COOLDOWN_SECONDS,
      this.env.wallNow(),
      SERVICE_COOLDOWN_SECONDS,
    );
  }

  private markWeeklyReadFailed(): void {
    for (const character of ACTIVE_APPLAUSE_CHARACTERS) {
      const entry = this.entry(character.characterId);
      if (currentButtonWeek(entry, this.env.monoNow())) continue;
      entry.readState = 'failed';
      this.notifyCharacter(character.characterId);
    }
    const current = this.weeklyRankingSnapshot;
    if (
      current.counts
      && (current.boundaryDeadlineMono ?? 0) > this.env.monoNow()
    ) {
      this.publishWeeklyRanking({ ...current, state: 'ready', refreshing: false });
    } else {
      this.publishWeeklyRanking({ state: 'failed', refreshing: false });
    }
  }

  private markRankingReadFailed(): void {
    const current = this.rankingSnapshot;
    if (current.counts) {
      this.publishRanking({ ...current, state: 'ready', refreshing: false });
    } else {
      this.publishRanking({ state: 'failed', refreshing: false });
    }
  }

  private mergeButtonAuthority(entry: CharacterEntry, authority: ApplausePeriodAuthority): void {
    const current = entry.buttonWeek;
    if (!current) {
      entry.buttonWeek = { ...authority };
    } else if (current.periodId === authority.periodId) {
      current.value = Math.max(current.value, authority.value);
      if (authority.authorityAtMs >= current.authorityAtMs) {
        current.authorityAtMs = authority.authorityAtMs;
        current.deadlineMono = authority.deadlineMono;
        current.boundaryDeadlineMono = authority.boundaryDeadlineMono;
      }
    } else if (authority.authorityAtMs > current.authorityAtMs) {
      entry.buttonWeek = { ...authority };
    }
    entry.readState = 'ready';
  }

  private mergeStatsTotal(entry: CharacterEntry, authority: ApplauseAuthority): void {
    if (!entry.statsTotal) {
      entry.statsTotal = authority;
      return;
    }
    entry.statsTotal.value = Math.max(entry.statsTotal.value, authority.value);
    if (authority.authorityAtMs >= entry.statsTotal.authorityAtMs) {
      entry.statsTotal.authorityAtMs = authority.authorityAtMs;
      entry.statsTotal.deadlineMono = authority.deadlineMono;
    }
  }

  private mergeStats(
    entry: CharacterEntry,
    periods: ApplausePeriods,
    counts: ApplauseCounts,
    freshness: Freshness,
  ): void {
    this.mergeStatsTotal(entry, {
      value: counts.total,
      authorityAtMs: freshness.authorityAtMs,
      deadlineMono: freshness.totalDeadlineMono,
    });

    for (const period of APPLAUSE_PERIOD_KEYS) {
      const periodEndMs = getApplausePeriodEndMs(period, periods[period]);
      if (periodEndMs === null || freshness.serverAtReceiptMs >= periodEndMs) continue;
      const incoming: ApplausePeriodAuthority = {
        periodId: periods[period],
        value: counts[period],
        authorityAtMs: freshness.authorityAtMs,
        deadlineMono: freshness.periodDeadlinesMono[period],
        boundaryDeadlineMono: freshness.periodBoundaryDeadlinesMono[period],
      };
      const current = entry.periods[period];
      if (!current) {
        entry.periods[period] = incoming;
      } else if (current.periodId === incoming.periodId) {
        current.value = Math.max(current.value, incoming.value);
        if (incoming.authorityAtMs >= current.authorityAtMs) {
          current.authorityAtMs = incoming.authorityAtMs;
          current.deadlineMono = incoming.deadlineMono;
          current.boundaryDeadlineMono = incoming.boundaryDeadlineMono;
        }
      } else if (incoming.authorityAtMs > current.authorityAtMs) {
        entry.periods[period] = incoming;
      }
    }
  }

  private mergeDeferredWeek(entry: CharacterEntry, authority: ApplausePeriodAuthority): void {
    const current = entry.deferredWeek;
    if (!current) {
      entry.deferredWeek = { ...authority };
      return;
    }
    if (current.periodId === authority.periodId) {
      current.value = Math.max(current.value, authority.value);
      if (authority.authorityAtMs >= current.authorityAtMs) {
        current.authorityAtMs = authority.authorityAtMs;
        current.deadlineMono = authority.deadlineMono;
        current.boundaryDeadlineMono = authority.boundaryDeadlineMono;
      }
    } else if (authority.authorityAtMs > current.authorityAtMs) {
      entry.deferredWeek = { ...authority };
    }
  }

  private hasOptimisticWork(characterId: number, entry: CharacterEntry): boolean {
    return entry.pending > 0
      || entry.inFlight > 0
      || this.heldLongPressForCharacter(characterId) > 0;
  }

  private promoteDeferredWeekIfSettled(characterId: number, entry: CharacterEntry): void {
    if (!entry.deferredWeek || this.hasOptimisticWork(characterId, entry)) return;
    this.mergeButtonAuthority(entry, entry.deferredWeek);
    entry.deferredWeek = undefined;
  }

  /**
   * Commits one character-state transition, then restores the invariant that
   * deferred server authority becomes visible as soon as local work settles.
   * Optimistic counters and long-press state must change through this boundary.
   */
  private transitionCharacter(
    characterId: number,
    transition: (entry: CharacterEntry) => void,
  ): void {
    const entry = this.entry(characterId);
    transition(entry);
    this.promoteDeferredWeekIfSettled(characterId, entry);
    this.notifyCharacter(characterId);
  }

  private applyGetWeek(
    characterId: number,
    week: number,
    weekId: string,
    freshness: Freshness,
    revisionAtStart: number,
  ): void {
    const authority = {
      value: week,
      periodId: weekId,
      authorityAtMs: freshness.authorityAtMs,
      deadlineMono: freshness.periodDeadlinesMono.week,
      boundaryDeadlineMono: freshness.periodBoundaryDeadlinesMono.week,
    };
    this.transitionCharacter(characterId, (entry) => {
      if (entry.revision !== revisionAtStart || this.hasOptimisticWork(characterId, entry)) {
        this.mergeDeferredWeek(entry, authority);
      } else {
        this.mergeButtonAuthority(entry, authority);
      }
      entry.readState = 'ready';
    });
  }

  /**
   * One request with a deadline on the store's clock. Running out of time
   * aborts the request's signal with ApplauseRequestTimedOut, which the fetch
   * rejects with; any other failure is raised as the fetch raised it.
   */
  private request(
    send: (signal: AbortSignal) => Promise<Response>,
    path: string,
    timeoutMs: number,
  ): Effect.Effect<Response, unknown> {
    // The deadline runs on the store's runner, whose clock tests control; the
    // request itself is the caller's. A runner that can no longer start the
    // deadline fails the request like any other fetch failure.
    return Effect.suspend(() => {
      const controller = new AbortController();
      const deadline = fork(Effect.sleep(timeoutMs).pipe(Effect.andThen(Effect.sync(() => {
        controller.abort(new ApplauseRequestTimedOut({ path, timeoutMs }));
      }))), { runner: this.env.runner });
      return portStep(() => send(controller.signal)).pipe(
        Effect.ensuring(Effect.sync(() => { deadline.interruptUnsafe(); })),
      );
    });
  }

  /**
   * Starts a deduplicated store read. `record` keeps the returned Promise and
   * gives back what forgets it, which runs once the read ends, always after
   * `record`. A read handles its own failures; one interrupted settles as
   * `stopped`.
   */
  private startRead<Result>(
    operation: Effect.Effect<Result>,
    stopped: Result,
    record: (request: Promise<Result>) => () => void,
  ): Promise<Result> {
    const fiber = fork(operation);
    const request = runPromise(Effect.map(Fiber.await(fiber), (exit) => (Exit.isSuccess(exit) ? exit.value : stopped)));
    const forget = record(request);
    fiber.addObserver(forget);
    return request;
  }

  private activeFetch(
    input: string,
    init?: RequestInit,
    timeoutMs = ACTIVE_REQUEST_TIMEOUT_MS,
  ): Effect.Effect<Response, unknown> {
    return this.request((signal) => this.env.fetch(input, { ...init, signal }), input, timeoutMs);
  }

  private activeAuthorizationFetch(
    input: string,
    init?: RequestInit,
    timeoutMs = ACTIVE_REQUEST_TIMEOUT_MS,
  ): Effect.Effect<Response, unknown> {
    return this.request((signal) => this.authorizationFetch(input, { ...init, signal }), input, timeoutMs);
  }

  private broadcastLocalQuota(): void {
    if (!this.localQuota || this.authorizationPersistence !== 'session') return;
    const message = encodeApplauseQuotaBroadcastMessage(
      quotaAuthorityToValue(this.localQuota),
    );
    try {
      this.quotaChannel?.postMessage(message);
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- postMessage throws on a channel already closed by dispose; cross-tab quota hints are optional and never affect write authority.
    } catch {
      // Cross-tab quota hints are optional and never affect write authority.
    }
  }

  private broadcastLocalCharacterQuota(characterId: number): void {
    if (this.authorizationPersistence !== 'session') return;
    const authority = this.localCharacterQuotas.get(characterId);
    if (!authority) return;
    const message = encodeApplauseQuotaBroadcastMessage(
      characterQuotaAuthorityToValue(authority),
    );
    try {
      this.quotaChannel?.postMessage(message);
    // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- postMessage throws on a channel already closed by dispose; cross-tab quota hints are optional and never affect write authority.
    } catch {
      // Cross-tab quota hints are optional and never affect write authority.
    }
  }

  private acceptLocalQuota(
    authority: ApplauseQuotaAuthority,
    reconcileLongPress = true,
  ): boolean {
    this.expireQuotaIfNeeded(false);
    const wasAccountQuotaExhausted = this.quotaIsExhausted();
    const dayResult = this.prepareQuotaDay(authority);
    if (dayResult === 'rejected') return false;

    if (!this.hasReceivedLocalQuota || !this.localQuota) {
      this.localQuota = { ...authority };
      this.broadcastQuota = undefined;
      this.hasReceivedLocalQuota = true;
    } else {
      const hasNewerServerAuthority = authority.authorityAtEpochMs !== undefined
        && (
          this.localQuota.authorityAtEpochMs === undefined
          || authority.authorityAtEpochMs > this.localQuota.authorityAtEpochMs
        );
      this.localQuota = hasNewerServerAuthority
        ? { ...authority }
        : {
          ...this.localQuota,
          // HTTP Date has one-second precision. An older or same-second
          // response may be stale, so retain the conservative lower value;
          // a later server response can raise the value after an admin reset.
          remaining: Math.min(this.localQuota.remaining, authority.remaining),
          resetAtEpochMs: Math.min(this.localQuota.resetAtEpochMs, authority.resetAtEpochMs),
          resetDeadlineMono: Math.min(
            this.localQuota.resetDeadlineMono,
            authority.resetDeadlineMono,
          ),
        };
    }
    this.localQuotaFresh = true;
    this.quotaResetAtEpochMs = Math.min(
      this.quotaResetAtEpochMs ?? authority.resetAtEpochMs,
      authority.resetAtEpochMs,
    );
    this.quotaResetDeadlineMono = Math.min(
      this.quotaResetDeadlineMono ?? authority.resetDeadlineMono,
      authority.resetDeadlineMono,
    );
    this.quotaRequest = {
      dayId: authority.dayId,
      resetAtEpochMs: this.quotaResetAtEpochMs,
      hasLocalAuthority: true,
    };
    this.persistQuotaSession();
    this.scheduleQuotaReset();
    this.broadcastLocalQuota();
    if (reconcileLongPress) this.reconcileLongPressQuota();
    this.notifyQuota();
    if (wasAccountQuotaExhausted !== this.quotaIsExhausted()) this.notifyGlobal();
    return true;
  }

  private markQuotaStale(): void {
    if (!this.localQuota) return;
    const changed = this.localQuotaFresh;
    this.localQuotaFresh = false;
    // A stale in-memory value remains useful as a muted hint, but must not be
    // restored as authoritative after refresh. Keep only the daily request
    // marker in sessionStorage until a later valid local header re-anchors it.
    this.persistQuotaSession();
    if (changed) this.notifyQuota();
  }

  private acceptLocalCharacterQuota(
    authority: ApplauseCharacterQuotaAuthority,
    reconcileLongPress = true,
  ): boolean {
    this.expireQuotaIfNeeded(false);
    const wasExhausted = this.characterQuotaIsExhausted(authority.characterId);
    const dayResult = this.prepareQuotaDay(authority);
    if (dayResult === 'rejected') return false;
    const current = this.localCharacterQuotas.get(authority.characterId);
    if (!current) {
      this.localCharacterQuotas.set(authority.characterId, { ...authority });
      this.broadcastCharacterQuotas.delete(authority.characterId);
    } else {
      const hasNewerServerAuthority = authority.authorityAtEpochMs !== undefined
        && (
          current.authorityAtEpochMs === undefined
          || authority.authorityAtEpochMs > current.authorityAtEpochMs
        );
      this.localCharacterQuotas.set(authority.characterId, hasNewerServerAuthority
        ? { ...authority }
        : {
            ...current,
            remaining: Math.min(current.remaining, authority.remaining),
            resetAtEpochMs: Math.min(current.resetAtEpochMs, authority.resetAtEpochMs),
            resetDeadlineMono: Math.min(
              current.resetDeadlineMono,
              authority.resetDeadlineMono,
            ),
          });
    }
    this.freshCharacterQuotaIds.add(authority.characterId);
    this.quotaResetAtEpochMs = Math.min(
      this.quotaResetAtEpochMs ?? authority.resetAtEpochMs,
      authority.resetAtEpochMs,
    );
    this.quotaResetDeadlineMono = Math.min(
      this.quotaResetDeadlineMono ?? authority.resetDeadlineMono,
      authority.resetDeadlineMono,
    );
    this.characterQuotaRequests.set(authority.characterId, {
      dayId: authority.dayId,
      resetAtEpochMs: this.quotaResetAtEpochMs,
      hasLocalAuthority: true,
    });
    this.persistQuotaSession();
    this.scheduleQuotaReset();
    this.broadcastLocalCharacterQuota(authority.characterId);
    if (reconcileLongPress) this.reconcileLongPressQuota();
    this.notifyQuota();
    if (wasExhausted !== this.characterQuotaIsExhausted(authority.characterId)) {
      this.notifyCharacter(authority.characterId);
    }
    return true;
  }

  private markCharacterQuotaStale(characterId: number): void {
    if (!this.localCharacterQuotas.has(characterId)) return;
    const changed = this.freshCharacterQuotaIds.delete(characterId);
    this.persistQuotaSession();
    if (changed) this.notifyQuota();
  }

  private acceptLocalAuthorities(authorities: ApplauseQuotaAuthorities): {
    account: boolean;
    characters: Set<number>;
  } {
    const account = this.acceptLocalQuota(authorities.account, false);
    const characters = new Set<number>();
    if (!account) return { account: false, characters };
    for (const authority of authorities.characters) {
      if (this.acceptLocalCharacterQuota(authority, false)) {
        characters.add(authority.characterId);
      }
    }
    this.reconcileLongPressQuota();
    return { account: true, characters };
  }

  private acceptQuotaBroadcast(event: MessageEvent): void {
    if (this.authorizationPersistence !== 'session') return;
    const message = parseApplauseQuotaBroadcastMessage(event.data);
    if (!message) return;
    const wallNow = this.env.wallNow();
    if (!Number.isFinite(wallNow) || message.resetAtEpochMs <= wallNow) return;
    const resetDeadlineMono = this.env.monoNow() + (message.resetAtEpochMs - wallNow);
    if ('characterId' in message) {
      const authority: ApplauseCharacterQuotaAuthority = {
        ...message,
        resetDeadlineMono,
      };
      this.expireQuotaIfNeeded(false);
      const wasAnyQuotaExhausted = this.anyQuotaIsExhausted();
      const dayResult = this.prepareQuotaDay(authority);
      if (dayResult === 'rejected') return;
      const current = this.broadcastCharacterQuotas.get(authority.characterId);
      this.broadcastCharacterQuotas.set(authority.characterId, current
        ? {
            ...current,
            remaining: Math.min(current.remaining, authority.remaining),
            resetAtEpochMs: Math.min(current.resetAtEpochMs, authority.resetAtEpochMs),
            resetDeadlineMono: Math.min(current.resetDeadlineMono, authority.resetDeadlineMono),
          }
        : authority);
      this.scheduleQuotaReset();
      this.notifyQuota();
      if (wasAnyQuotaExhausted !== this.anyQuotaIsExhausted()) this.notifyGlobal();
      return;
    }
    const authority: ApplauseQuotaAuthority = {
      ...message,
      resetDeadlineMono,
    };
    this.expireQuotaIfNeeded(false);
    const wasExhausted = this.quotaIsExhausted();
    const dayResult = this.prepareQuotaDay(authority);
    if (dayResult === 'rejected') return;
    if (!this.broadcastQuota) {
      this.broadcastQuota = authority;
    } else {
      this.broadcastQuota = {
        ...this.broadcastQuota,
        remaining: Math.min(this.broadcastQuota.remaining, authority.remaining),
        resetAtEpochMs: Math.min(
          this.broadcastQuota.resetAtEpochMs,
          authority.resetAtEpochMs,
        ),
        resetDeadlineMono: Math.min(
          this.broadcastQuota.resetDeadlineMono,
          authority.resetDeadlineMono,
        ),
      };
    }
    this.scheduleQuotaReset();
    this.notifyQuota();
    if (wasExhausted !== this.quotaIsExhausted()) this.notifyGlobal();
  }

  prefetchQuota = (characterId?: number): Promise<ApplauseQuotaPrefetchResult> => {
    this.expireQuotaIfNeeded(false);
    if (!this.authorizationId) return Promise.resolve({ state: 'unavailable' });
    if (characterId !== undefined && !getActiveApplauseCharacterById(characterId)) {
      return Promise.resolve({ state: 'unavailable' });
    }
    const localQuota = this.localQuota;
    const accountAvailable = Boolean(
      localQuota
      && this.localQuotaFresh
      && localQuota.dayId === this.activeQuotaDayId
    );
    const characterQuota = characterId === undefined
      ? undefined
      : this.localCharacterQuotas.get(characterId);
    const characterAvailable = characterId === undefined || Boolean(
      characterQuota
      && this.freshCharacterQuotaIds.has(characterId)
      && characterQuota.dayId === this.activeQuotaDayId
    );
    if (accountAvailable && characterAvailable && localQuota) {
      const snapshot = this.getQuotaSnapshot(characterId);
      const characterRemaining = snapshot.character?.remaining;
      return Promise.resolve({
        state: 'available',
        remaining: snapshot.effectiveRemaining,
        accountRemaining: snapshot.remaining,
        ...(characterRemaining === undefined ? {} : { characterRemaining }),
      });
    }
    if (characterId === undefined) {
      if (this.quotaRequestPromise) return this.quotaRequestPromise;
      if (this.quotaRequest) return Promise.resolve({ state: 'unavailable' });
    } else {
      const pendingRequest = this.characterQuotaRequestPromises.get(characterId);
      if (pendingRequest) return pendingRequest;
      if (this.characterQuotaRequests.has(characterId)) {
        return Promise.resolve({ state: 'unavailable' });
      }
    }
    const clientDay = getClientBeijingDayWindow(this.env.wallNow());
    if (!clientDay) return Promise.resolve({ state: 'unavailable' });

    let dayId = clientDay.dayId;
    let resetAtEpochMs = clientDay.resetAtEpochMs;
    let resetDeadlineMono = this.env.monoNow() + Math.max(0, resetAtEpochMs - this.env.wallNow());
    if (
      this.activeQuotaDayId
      && this.quotaResetAtEpochMs !== undefined
      && this.quotaResetDeadlineMono !== undefined
    ) {
      dayId = this.activeQuotaDayId;
      resetAtEpochMs = this.quotaResetAtEpochMs;
      resetDeadlineMono = this.quotaResetDeadlineMono;
    }
    // The client-clock fallback exists only to dedupe this page session's GET.
    // It must never create or advance the server-derived active day gate.
    this.quotaRequest ??= { dayId, resetAtEpochMs, hasLocalAuthority: false };
    if (characterId !== undefined) {
      this.characterQuotaRequests.set(characterId, {
        dayId,
        resetAtEpochMs,
        hasLocalAuthority: false,
      });
    }
    this.quotaResetAtEpochMs = resetAtEpochMs;
    this.quotaResetDeadlineMono = resetDeadlineMono;
    this.persistQuotaSession();
    this.scheduleQuotaReset();

    const authorizationId = this.authorizationId;
    return this.startRead(this.fetchQuota(authorizationId, characterId), { state: 'unavailable' }, (request) => {
      if (characterId === undefined) this.quotaRequestPromise = request;
      else this.characterQuotaRequestPromises.set(characterId, request);
      return () => {
        if (characterId === undefined) {
          if (this.quotaRequestPromise === request) this.quotaRequestPromise = undefined;
        } else if (this.characterQuotaRequestPromises.get(characterId) === request) {
          this.characterQuotaRequestPromises.delete(characterId);
        }
      };
    });
  };

  private fetchQuota(
    authorizationId: string,
    characterId?: number,
  ): Effect.Effect<ApplauseQuotaPrefetchResult> {
    return Effect.gen({ self: this }, function* (): Effect.fn.Return<ApplauseQuotaPrefetchResult, unknown> {
      const path = characterId === undefined
        ? '/api/v1/characters/applause/quota'
        : `/api/v1/characters/applause/quota?characterId=${characterId}`;
      const response = yield* this.activeAuthorizationFetch(path);
      if (this.authorizationId !== authorizationId) return { state: 'unavailable' };
      if (response.status === 401) {
        this.handleUnauthorized();
        return { state: 'unavailable' };
      }
      const authorities = response.status === 204 && response.headers.get('Content-Type') === null
        ? parseApplauseQuotaAuthorities(response.headers, this.env.monoNow())
        : null;
      if (!authorities) {
        if (characterId === undefined) this.markQuotaStale();
        else this.markCharacterQuotaStale(characterId);
        return { state: 'unavailable' };
      }
      let characterAuthority: ApplauseCharacterQuotaAuthority | undefined;
      if (characterId !== undefined) {
        characterAuthority = authorities.characters.length === 1
          && authorities.characters[0]?.characterId === characterId
          ? authorities.characters[0]
          : undefined;
        if (!characterAuthority) {
          this.acceptLocalQuota(authorities.account, false);
          this.markCharacterQuotaStale(characterId);
          return { state: 'unavailable' };
        }
      } else if (authorities.characters.length > 0) {
        this.markQuotaStale();
        return { state: 'unavailable' };
      }
      const accepted = this.acceptLocalAuthorities(authorities);
      if (
        !accepted.account
        || (characterId !== undefined && !accepted.characters.has(characterId))
      ) {
        if (characterId === undefined) this.markQuotaStale();
        else this.markCharacterQuotaStale(characterId);
        return { state: 'unavailable' };
      }
      if (authorities.account.remaining === 0) {
        const discarded = this.currentWrites(this.pendingCharacterIds());
        this.discardPending();
        this.emitNotice('dailyApplauseExhausted', discarded);
      } else if (characterAuthority?.remaining === 0) {
        const discarded = this.currentWrites(this.pendingCharacterIds(characterId));
        this.discardPending(characterId);
        this.emitNotice('characterDailyApplauseExhausted', discarded);
      }
      const snapshot = this.getQuotaSnapshot(characterId);
      return {
        state: 'available',
        remaining: snapshot.effectiveRemaining,
        accountRemaining: snapshot.remaining,
        ...(snapshot.character ? { characterRemaining: snapshot.character.remaining } : {}),
      };
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch(() => Effect.sync((): ApplauseQuotaPrefetchResult => {
        if (this.authorizationId === authorizationId) {
          if (characterId === undefined) this.markQuotaStale();
          else this.markCharacterQuotaStale(characterId);
        }
        return { state: 'unavailable' };
      })),
    );
  }

  ensureQuota = (): Promise<void> => runPromise(Effect.asVoid(awaitPort(this.prefetchQuota())));

  private refreshWeeklyAfterBoundary(): void {
    if (
      !this.weeklyBoundaryRefreshPending
      || this.weeklyConsumerCount === 0
      || this.isHidden()
    ) return;
    this.weeklyBoundaryRefreshPending = false;
    void this.ensureWeeklyRanking();
  }

  private scheduleWeekBoundary(): void {
    this.weekBoundaryTimer.clear();
    const now = this.env.monoNow();
    const deadlines = [
      ...Array.from(this.entries.values(), (entry) => entry.buttonWeek?.boundaryDeadlineMono),
      ...Array.from(this.entries.values(), (entry) => entry.deferredWeek?.boundaryDeadlineMono),
      this.weeklyRankingSnapshot.boundaryDeadlineMono,
    ].filter((deadline): deadline is number => typeof deadline === 'number' && deadline > now);
    if (deadlines.length === 0) return;
    this.weekBoundaryTimer.arm(Math.max(0, Math.min(...deadlines) - now), () => {
      this.expireWeekState();
    });
  }

  private expireWeekState(): void {
    const now = this.env.monoNow();
    let rankingExpired = false;
    let buttonExpired = false;
    for (const [characterId, entry] of this.entries) {
      let changed = false;
      if (entry.buttonWeek && entry.buttonWeek.boundaryDeadlineMono <= now) {
        entry.buttonWeek = undefined;
        entry.readState = 'idle';
        buttonExpired = true;
        changed = true;
      }
      if (entry.deferredWeek && entry.deferredWeek.boundaryDeadlineMono <= now) {
        entry.deferredWeek = undefined;
      }
      if (changed) this.notifyCharacter(characterId);
    }
    if (
      this.weeklyRankingSnapshot.boundaryDeadlineMono !== undefined
      && this.weeklyRankingSnapshot.boundaryDeadlineMono <= now
    ) {
      rankingExpired = true;
      this.publishWeeklyRanking({ state: 'idle', refreshing: false });
    }

    if ((rankingExpired || buttonExpired) && this.weeklyConsumerCount > 0) {
      this.weeklyBoundaryRefreshPending = true;
    }
    this.refreshWeeklyAfterBoundary();
    this.scheduleWeekBoundary();
  }

  registerWeeklyConsumer = (): (() => void) => {
    this.weeklyConsumerCount += 1;
    void this.ensureWeeklyRanking();
    return () => {
      this.weeklyConsumerCount = Math.max(0, this.weeklyConsumerCount - 1);
      if (this.weeklyConsumerCount === 0) this.weeklyBoundaryRefreshPending = false;
    };
  };

  registerRankingConsumer = (): (() => void) => {
    void this.ensureRankings();
    return () => undefined;
  };

  registerCharacterConsumer = (_characterId: number): (() => void) => this.registerWeeklyConsumer();

  ensureWeeklyRanking = (): Promise<void> => this.ensureWeeklyRankingInternal(false);

  refreshWeeklyRanking = (): Promise<void> => this.ensureWeeklyRankingInternal(true);

  private ensureWeeklyRankingInternal(force: boolean): Promise<void> {
    const now = this.env.monoNow();
    if (
      !force
      && this.weeklyRankingSnapshot.state === 'ready'
      && this.weeklyRankingSnapshot.counts
      && (this.weeklyRankingSnapshot.boundaryDeadlineMono ?? 0) > now
    ) return Promise.resolve();
    if (this.weeklyRequest) return this.weeklyRequest;
    if (this.isReadDisabled()) {
      this.markWeeklyReadFailed();
      return Promise.resolve();
    }

    this.publishWeeklyRanking(this.weeklyRankingSnapshot.counts
      ? { ...this.weeklyRankingSnapshot, state: 'ready', refreshing: true }
      : { state: 'loading', refreshing: false });
    const revisions = new Map(ACTIVE_APPLAUSE_CHARACTERS.map((character) => [
      character.characterId,
      this.entry(character.characterId).revision,
    ]));
    const generation = this.networkGeneration;
    return this.startRead(this.fetchWeekly(revisions, generation), undefined, (request) => {
      this.weeklyRequest = request;
      return () => {
        if (this.weeklyRequest === request) {
          this.weeklyRequest = undefined;
        }
      };
    });
  }

  private fetchWeekly(revisions: ReadonlyMap<number, number>, generation: number): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const response = yield* this.activeFetch('/api/v1/characters/applause/rankings/weekly');
      if (generation !== this.networkGeneration) return;
      if (response.status === 200) {
        const parsed = parseApplauseWeeklyResponse(
          yield* safeJson(response),
        );
        const freshness = parsed
          ? computeFreshness(
            parsed.asOf,
            responseCacheAgeMs(response),
            parsed.periods,
            this.env,
            {
              rejectFutureTimestamp: true,
              responseDate: response.headers.get('Date'),
            },
          )
          : null;
        if (!parsed || !freshness || freshness.periodBoundaryDeadlinesMono.week <= this.env.monoNow()) {
          this.markWeeklyReadFailed();
          return;
        }

        const counts = new Map(parsed.characters.map((character) => [
          character.characterId,
          character.week,
        ]));
        for (const character of parsed.characters) {
          if (!getActiveApplauseCharacterById(character.characterId)) continue;
          this.applyGetWeek(
            character.characterId,
            character.week,
            parsed.periods.week,
            freshness,
            revisions.get(character.characterId) ?? 0,
          );
        }
        this.publishNewerWeeklySnapshot(
          counts,
          parsed.periods.week,
          freshness,
        );
        this.scheduleWeekBoundary();
        return;
      }
      if (response.status === 429) {
        this.setReadCooldown(retryAfterSeconds(
          response,
          DEFAULT_RATE_COOLDOWN_SECONDS,
          this.env.wallNow(),
          MAX_READ_RETRY_AFTER_SECONDS,
        ));
      } else if (isServiceStatus(response.status)) {
        this.enterServiceCooldown(
          'weeklyRankingsFailed',
          this.serviceCooldownSeconds(response),
        );
        return;
      }
      this.markWeeklyReadFailed();
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch(() => Effect.sync(() => {
        if (generation === this.networkGeneration) this.markWeeklyReadFailed();
      })),
    );
  }

  private publishNewerWeeklySnapshot(
    counts: ReadonlyMap<number, number>,
    weekId: string,
    freshness: Freshness,
  ): void {
    const current = this.weeklyRankingSnapshot;
    const currentAuthorityAtMs = current.authorityAtMs;
    if (currentAuthorityAtMs !== undefined && freshness.authorityAtMs < currentAuthorityAtMs) {
      if (current.weekId === weekId && current.counts) {
        this.publishWeeklyRanking({
          ...current,
          refreshing: false,
        });
      } else if (current.refreshing) {
        this.publishWeeklyRanking({ ...current, refreshing: false });
      }
      return;
    }

    const mergedCounts = mergeWeeklyCounts(
      counts,
      current.weekId === weekId ? current.counts : undefined,
    );

    this.publishWeeklyRanking({
      state: 'ready',
      refreshing: false,
      weekId,
      counts: mergedCounts,
      rankings: rankApplauseDimension(mergedCounts),
      authorityAtMs: freshness.authorityAtMs,
      freshDeadlineMono: freshness.periodDeadlinesMono.week,
      boundaryDeadlineMono: freshness.periodBoundaryDeadlinesMono.week,
    });
  }

  private publishWeeklySnapshotFromFull(
    counts: ReadonlyMap<number, ApplauseCounts>,
    weekId: string,
    freshness: Freshness,
  ): void {
    if (freshness.periodBoundaryDeadlinesMono.week <= this.env.monoNow()) return;

    const current = this.weeklyRankingSnapshot;
    if (
      current.authorityAtMs !== undefined
      && current.authorityAtMs > freshness.authorityAtMs
    ) return;

    const incoming = new Map<number, number>();
    for (const [characterId, value] of counts) incoming.set(characterId, value.week);
    const mergedCounts = mergeWeeklyCounts(
      incoming,
      current.weekId === weekId ? current.counts : undefined,
    );

    this.publishWeeklyRanking({
      state: 'ready',
      refreshing: current.refreshing,
      weekId,
      counts: mergedCounts,
      rankings: rankApplauseDimension(mergedCounts),
      authorityAtMs: freshness.authorityAtMs,
      freshDeadlineMono: freshness.periodDeadlinesMono.week,
      boundaryDeadlineMono: freshness.periodBoundaryDeadlinesMono.week,
    });
  }

  private publishNewerFullRankingSnapshot(
    counts: ReadonlyMap<number, ApplauseCounts>,
    periods: ApplausePeriods,
    freshness: Freshness,
  ): void {
    const current = this.rankingSnapshot;
    const currentAuthorityAtMs = current.authorityAtMs;
    if (currentAuthorityAtMs !== undefined && freshness.authorityAtMs <= currentAuthorityAtMs) {
      if (current.refreshing) {
        this.publishRanking({ ...current, refreshing: false });
      }
      return;
    }

    let mergedCounts = counts;
    if (
      current.counts
      && current.periods
      && current.periods.day === periods.day
      && current.periods.week === periods.week
      && current.periods.month === periods.month
      && current.periods.year === periods.year
    ) {
      const merged = new Map<number, ApplauseCounts>();
      for (const characterId of new Set([...counts.keys(), ...current.counts.keys()])) {
        const incoming = counts.get(characterId);
        const local = current.counts.get(characterId);
        if (!incoming && local) {
          merged.set(characterId, local);
          continue;
        }
        if (incoming && !local) {
          merged.set(characterId, incoming);
          continue;
        }
        if (incoming && local) {
          merged.set(characterId, Object.freeze({
            day: Math.max(incoming.day, local.day),
            week: Math.max(incoming.week, local.week),
            month: Math.max(incoming.month, local.month),
            year: Math.max(incoming.year, local.year),
            total: Math.max(incoming.total, local.total),
          }));
        }
      }
      mergedCounts = merged;
    }

    this.publishRanking({
      state: 'ready',
      refreshing: false,
      periods: Object.freeze({ ...periods }),
      counts: mergedCounts,
      rankings: rankApplauseCounts(mergedCounts),
      authorityAtMs: freshness.authorityAtMs,
      freshDeadlineMono: freshness.totalDeadlineMono,
      periodBoundaryDeadlinesMono: Object.freeze({
        ...freshness.periodBoundaryDeadlinesMono,
      }),
    });
  }

  private patchWeeklyRankingFromPost(
    weekId: string,
    applied: ReadonlyArray<{ characterId: number; counts: ApplauseCounts }>,
    freshness: Freshness,
  ): void {
    const current = this.weeklyRankingSnapshot;
    if (current.state !== 'ready' || !current.counts || current.weekId !== weekId) return;

    let changed = false;
    const counts = new Map(current.counts);
    for (const item of applied) {
      if (!counts.has(item.characterId)) continue;
      const previous = counts.get(item.characterId)!;
      const next = Math.max(previous, item.counts.week);
      if (next !== previous) {
        counts.set(item.characterId, next);
        changed = true;
      }
    }
    if (!changed) return;

    this.publishWeeklyRanking({
      state: 'ready',
      refreshing: current.refreshing,
      weekId,
      counts,
      rankings: rankApplauseDimension(counts),
      authorityAtMs: Math.max(current.authorityAtMs ?? 0, freshness.authorityAtMs),
      freshDeadlineMono: current.freshDeadlineMono,
      boundaryDeadlineMono: current.boundaryDeadlineMono,
    });
  }

  private patchFullRankingFromPost(
    periods: ApplausePeriods,
    applied: ReadonlyArray<{ characterId: number; counts: ApplauseCounts }>,
    freshness: Freshness,
  ): void {
    const current = this.rankingSnapshot;
    if (
      current.state !== 'ready'
      || !current.counts
      || !current.periods
      || current.periods.day !== periods.day
      || current.periods.week !== periods.week
      || current.periods.month !== periods.month
      || current.periods.year !== periods.year
    ) {
      return;
    }

    let changed = false;
    const counts = new Map<number, ApplauseCounts>();
    for (const [characterId, value] of current.counts) {
      counts.set(characterId, value);
    }
    for (const item of applied) {
      const previous = counts.get(item.characterId);
      if (!previous) continue;
      const next = Object.freeze({
        day: Math.max(previous.day, item.counts.day),
        week: Math.max(previous.week, item.counts.week),
        month: Math.max(previous.month, item.counts.month),
        year: Math.max(previous.year, item.counts.year),
        total: Math.max(previous.total, item.counts.total),
      });
      if (
        next.day !== previous.day
        || next.week !== previous.week
        || next.month !== previous.month
        || next.year !== previous.year
        || next.total !== previous.total
      ) {
        counts.set(item.characterId, next);
        changed = true;
      }
    }
    if (!changed) return;

    this.publishRanking({
      state: 'ready',
      refreshing: current.refreshing,
      periods: current.periods,
      counts,
      rankings: rankApplauseCounts(counts),
      authorityAtMs: Math.max(current.authorityAtMs ?? 0, freshness.authorityAtMs),
      freshDeadlineMono: current.freshDeadlineMono,
      periodBoundaryDeadlinesMono: current.periodBoundaryDeadlinesMono,
    });
  }

  ensureRankings = (): Promise<void> => {
    if (this.rankingRequest) return this.rankingRequest;
    if (this.isReadDisabled()) {
      this.markRankingReadFailed();
      return Promise.resolve();
    }

    this.publishRanking(this.rankingSnapshot.counts
      ? { ...this.rankingSnapshot, state: 'ready', refreshing: true }
      : { state: 'loading', refreshing: false });
    const revisions = new Map(ACTIVE_APPLAUSE_CHARACTERS.map((character) => [
      character.characterId,
      this.entry(character.characterId).revision,
    ]));
    const generation = this.networkGeneration;
    const requestTimeoutMs = this.rankingSnapshot.counts
      ? ACTIVE_REQUEST_TIMEOUT_MS
      : FULL_RANKING_REQUEST_TIMEOUT_MS;
    return this.startRead(this.fetchRankings(revisions, generation, requestTimeoutMs), undefined, (request) => {
      this.rankingRequest = request;
      return () => {
        if (this.rankingRequest === request) {
          this.rankingRequest = undefined;
        }
      };
    });
  };

  private fetchRankings(
    revisions: ReadonlyMap<number, number>,
    generation: number,
    requestTimeoutMs: number,
  ): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const response = yield* this.activeFetch(
        '/api/v1/characters/applause/rankings',
        undefined,
        requestTimeoutMs,
      );
      if (generation !== this.networkGeneration) return;
      if (response.status === 200) {
        const parsed = parseApplauseRankingResponse(yield* safeJson(response));
        const freshness = parsed
          ? computeFreshness(
            parsed.asOf,
            responseCacheAgeMs(response),
            parsed.periods,
            this.env,
            {
              rejectFutureTimestamp: true,
              responseDate: response.headers.get('Date'),
            },
          )
          : null;
        if (!parsed || !freshness) {
          this.markRankingReadFailed();
          return;
        }

        const counts = new Map(parsed.characters.map((character) => [
          character.characterId,
          Object.freeze({ ...character.counts }),
        ]));
        for (const character of parsed.characters) {
          if (!getActiveApplauseCharacterById(character.characterId)) continue;
          const entry = this.entry(character.characterId);
          this.mergeStats(entry, parsed.periods, character.counts, freshness);
          this.applyGetWeek(
            character.characterId,
            character.counts.week,
            parsed.periods.week,
            freshness,
            revisions.get(character.characterId) ?? 0,
          );
        }

        this.publishWeeklySnapshotFromFull(counts, parsed.periods.week, freshness);
        this.publishNewerFullRankingSnapshot(counts, parsed.periods, freshness);

        this.scheduleWeekBoundary();
        return;
      }
      if (response.status === 429) {
        this.setReadCooldown(retryAfterSeconds(
          response,
          DEFAULT_RATE_COOLDOWN_SECONDS,
          this.env.wallNow(),
          MAX_READ_RETRY_AFTER_SECONDS,
        ));
      } else if (isServiceStatus(response.status)) {
        this.enterServiceCooldown(
          'rankingsFailed',
          this.serviceCooldownSeconds(response),
        );
        return;
      }
      this.markRankingReadFailed();
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch(() => Effect.sync(() => {
        if (generation === this.networkGeneration) this.markRankingReadFailed();
      })),
    );
  }

  applaud = (characterId: number): boolean => {
    if (!this.canWriteCharacter(characterId)) return false;
    const current = this.projectedCharacterCount(characterId);
    if (!Number.isSafeInteger(current) || current >= Number.MAX_SAFE_INTEGER) {
      this.emitNotice('applauseFailed', this.currentWrites([characterId]));
      return false;
    }
    void this.prefetchQuota(characterId);
    this.transitionCharacter(characterId, (entry) => {
      entry.pending += 1;
      entry.revision += 1;
      this.quotaPending += 1;
    });
    const now = this.env.monoNow();
    this.firstPendingMono ??= now;
    this.lastClickMono = now;
    this.notifyQuota();
    if (this.batchLimitReached()) {
      this.clearSchedulerTimers();
      this.drain();
    } else {
      this.scheduleDrain();
    }
    return true;
  };

  private longPressUpdate(
    session: LongPressSessionState,
    accepted = 0,
  ): ApplauseLongPressUpdate {
    return {
      id: session.id,
      generated: session.generated,
      limit: session.limit,
      accepted,
    };
  }

  beginLongPress = (
    characterId: number,
    quotaPending: boolean,
  ): ApplauseLongPressSession | null => {
    if (!this.canWriteCharacter(characterId)) return null;
    if (this.activeLongPressId !== undefined) this.endLongPress(this.activeLongPressId);
    const quota = this.getQuotaSnapshot(characterId);
    this.longPressSequence += 1;
    const session: LongPressSessionState = {
      id: this.longPressSequence,
      characterId,
      generated: 0,
      limit: quota.character?.hasLocalAuthority || quota.hasLocalAuthority
        ? quota.effectiveRemaining
        : APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
      held: 0,
      committed: 0,
      quotaGate: quotaPending ? 'pending' : 'released',
      ended: false,
    };
    this.longPressSessions.set(session.id, session);
    this.activeLongPressId = session.id;
    this.clearSchedulerTimers();
    if (this.pendingEntries().length > 0 && !this.networkWriteOutstanding) {
      this.immediateDrainRequested = true;
      this.drain();
    }
    return this.longPressUpdate(session);
  };

  private moveLongPressHeld(
    session: LongPressSessionState,
    count: number,
  ): void {
    if (count <= 0 || count > session.held) return;
    this.transitionCharacter(session.characterId, (entry) => {
      session.held -= count;
      session.committed += count;
      entry.pending += count;
    });
    const now = this.env.monoNow();
    this.firstPendingMono ??= now;
    this.lastClickMono = now;
  }

  private releaseLongPressHeld(
    session: LongPressSessionState,
    includePartial: boolean,
  ): number {
    if (this.networkWriteOutstanding || session.held <= 0) return 0;
    if (session.held < APPLAUSE_MAX_BATCH_DELTA && !includePartial) return 0;
    const moved = Math.min(session.held, APPLAUSE_MAX_BATCH_DELTA);
    this.moveLongPressHeld(session, moved);
    return moved;
  }

  private discardLongPressHeld(
    predicate: (session: LongPressSessionState) => boolean = () => true,
  ): void {
    let discarded = 0;
    const discardedCharacterIds = new Set<number>();
    for (const [sessionId, session] of this.longPressSessions) {
      if (!predicate(session)) continue;
      const held = session.held;
      discarded += held;
      if (held > 0) discardedCharacterIds.add(session.characterId);
      this.quotaPending = Math.max(0, this.quotaPending - held);
      this.transitionCharacter(session.characterId, () => {
        session.generated -= held;
        session.held = 0;
        this.longPressSessions.delete(sessionId);
        if (this.activeLongPressId === sessionId) this.activeLongPressId = undefined;
      });
    }
    if (discarded > 0) {
      this.notifyQuota();
    }
    // Held applause was never sent, so it was not counted.
    this.reportActionFailure('applauseFailed', this.currentWrites([...discardedCharacterIds]));
  }

  private advanceLongPressSessions(): void {
    if (this.networkWriteOutstanding) return;
    for (const [sessionId, session] of this.longPressSessions) {
      if (session.quotaGate === 'pending') continue;
      if (session.quotaGate === 'fallback') {
        if (session.committed > 0) continue;
        if (!session.ended && session.generated < session.limit) continue;
      }
      const moved = this.releaseLongPressHeld(session, session.ended);
      if (session.ended && session.held === 0) this.longPressSessions.delete(sessionId);
      if (moved <= 0) continue;
      this.singleCharacterBatch = {
        characterId: session.characterId,
        delta: moved,
      };
      this.clearSchedulerTimers();
      this.drain();
      return;
    }
  }

  private reconcileLongPressQuota(): void {
    const sessionIds = Array.from(this.longPressSessions.keys());
    for (const sessionId of sessionIds) {
      const session = this.longPressSessions.get(sessionId);
      if (!session) continue;
      this.shrinkLongPressLimit(sessionId);
      if (session.quotaGate !== 'released') session.quotaGate = 'released';
    }
    this.advanceLongPressSessions();
  }

  addLongPress = (
    sessionId: number,
    count: number,
  ): ApplauseLongPressUpdate | null => {
    const session = this.longPressSessions.get(sessionId);
    if (
      !session
      || session.ended
      || this.activeLongPressId !== sessionId
      || !this.hasWriteSessionForCharacter(session.characterId)
    ) return null;
    if (
      !Number.isSafeInteger(count)
      || count <= 0
      || this.isWriteDisabled()
      || this.characterQuotaIsExhausted(session.characterId)
    ) {
      return this.longPressUpdate(session);
    }
    const current = this.projectedCharacterCount(session.characterId);
    const safeRoom = Number.MAX_SAFE_INTEGER - current;
    const gestureRoom = session.limit - session.generated;
    const accepted = Math.min(count, safeRoom, gestureRoom);
    if (!Number.isSafeInteger(accepted) || accepted <= 0) {
      if (safeRoom <= 0) this.emitNotice('applauseFailed', this.currentWrites([session.characterId]));
      return this.longPressUpdate(session);
    }
    this.transitionCharacter(session.characterId, (entry) => {
      session.generated += accepted;
      session.held += accepted;
      entry.revision += 1;
      this.quotaPending += accepted;
    });
    this.notifyQuota();
    if (session.quotaGate !== 'pending') this.advanceLongPressSessions();
    return this.longPressUpdate(session, accepted);
  };

  shrinkLongPressLimit = (
    sessionId: number,
  ): ApplauseLongPressUpdate | null => {
    const session = this.longPressSessions.get(sessionId);
    if (!session) return null;

    const localQuota = this.localQuota;
    const accountBaseRemaining = localQuota && localQuota.dayId === this.activeQuotaDayId
      ? localQuota.remaining
      : APPLAUSE_DAILY_QUOTA_THRESHOLD;
    const localCharacterQuota = this.localCharacterQuotas.get(session.characterId);
    const characterBaseRemaining = localCharacterQuota
      && localCharacterQuota.dayId === this.activeQuotaDayId
      ? localCharacterQuota.remaining
      : APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD;
    const otherAccountOutstanding = Math.max(
      0,
      this.quotaPending
        + this.quotaInFlight
        - session.held
        - session.committed,
    );
    const entry = this.entry(session.characterId);
    const otherCharacterOutstanding = Math.max(
      0,
      entry.pending
        + entry.inFlight
        + this.heldLongPressForCharacter(session.characterId)
        - session.held
        - session.committed,
    );
    const executableRemaining = Math.min(
      Math.max(0, accountBaseRemaining - otherAccountOutstanding),
      Math.max(0, characterBaseRemaining - otherCharacterOutstanding),
    );
    const nextLimit = Math.min(
      session.limit,
      APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
      session.committed + executableRemaining,
    );
    const excess = Math.max(0, session.generated - nextLimit);
    const removed = Math.min(excess, session.held);
    session.limit = Math.max(session.committed, nextLimit);
    if (removed > 0) {
      this.transitionCharacter(session.characterId, (current) => {
        session.held -= removed;
        session.generated -= removed;
        current.revision += 1;
        this.quotaPending = Math.max(0, this.quotaPending - removed);
      });
      this.notifyQuota();
    }
    return this.longPressUpdate(session);
  };

  releaseLongPressQuota = (sessionId: number, allowSingleBatchOnly = false): void => {
    const session = this.longPressSessions.get(sessionId);
    if (!session) return;
    session.quotaGate = allowSingleBatchOnly ? 'fallback' : 'released';
    this.advanceLongPressSessions();
  };

  endLongPress = (sessionId: number): void => {
    const session = this.longPressSessions.get(sessionId);
    if (!session || session.ended) return;
    session.ended = true;
    if (this.activeLongPressId === sessionId) this.activeLongPressId = undefined;
    this.clearSchedulerTimers();
    if (session.quotaGate === 'pending') return;
    this.immediateDrainRequested = true;
    this.advanceLongPressSessions();
    if (session.held === 0) this.longPressSessions.delete(session.id);
    this.scheduleDrain();
  };

  cancelLongPress = (sessionId: number): void => {
    const session = this.longPressSessions.get(sessionId);
    if (!session) return;
    if (this.activeLongPressId === sessionId) this.activeLongPressId = undefined;
    this.longPressSessions.delete(session.id);
    if (session.held > 0) {
      const held = session.held;
      this.transitionCharacter(session.characterId, (entry) => {
        entry.revision += 1;
        this.quotaPending = Math.max(0, this.quotaPending - held);
      });
      this.notifyQuota();
    }
    this.scheduleDrain();
  };

  private pendingCharacterIds(characterId?: number): number[] {
    return this.pendingEntries()
      .map(([entryCharacterId]) => entryCharacterId)
      .filter((entryCharacterId) => characterId === undefined || entryCharacterId === characterId);
  }

  private pendingEntries(): Array<[number, CharacterEntry]> {
    return Array.from(this.entries.entries()).filter(([, entry]) => entry.pending > 0);
  }

  private batchLimitReached(): boolean {
    const pending = this.pendingEntries();
    return pending.length >= APPLAUSE_MAX_BATCH_CHARACTERS
      || pending.reduce((sum, [, entry]) => sum + entry.pending, 0) >= APPLAUSE_MAX_BATCH_DELTA;
  }

  private isHidden(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden';
  }

  private scheduleDrain(): void {
    if (
      this.networkWriteOutstanding
      || this.isHidden()
      || this.isWriteDisabled()
      || this.pendingEntries().length === 0
    ) return;
    if (this.immediateDrainRequested) {
      this.drain();
      return;
    }
    if (this.activeLongPressId !== undefined) {
      if (this.batchLimitReached()) this.drain();
      return;
    }
    const now = this.env.monoNow();
    const idleDelay = Math.max(0, IDLE_FLUSH_MS - (now - (this.lastClickMono ?? now)));
    const maxDelay = Math.max(0, MAX_FLUSH_MS - (now - (this.firstPendingMono ?? now)));
    this.idleTimer.arm(idleDelay, () => {
      this.drain();
    });
    if (!this.maxTimer.armed) {
      this.maxTimer.arm(maxDelay, () => {
        this.drain();
      });
    }
  }

  private sealBatch(): PendingBatch | null {
    const authorizationId = this.authorizationId;
    if (!authorizationId) return null;
    const singleCharacterBatch = this.singleCharacterBatch;
    if (singleCharacterBatch) {
      const entry = this.entry(singleCharacterBatch.characterId);
      const delta = Math.min(
        entry.pending,
        singleCharacterBatch.delta,
        APPLAUSE_MAX_BATCH_DELTA,
      );
      if (delta <= 0) {
        this.singleCharacterBatch = undefined;
        return null;
      }
      this.transitionCharacter(singleCharacterBatch.characterId, (current) => {
        current.pending -= delta;
        current.inFlight += delta;
        this.quotaPending = Math.max(0, this.quotaPending - delta);
        this.quotaInFlight += delta;
      });
      this.singleCharacterBatch = singleCharacterBatch.delta === delta
        ? undefined
        : { ...singleCharacterBatch, delta: singleCharacterBatch.delta - delta };
      this.notifyQuota();
      this.cursorAfterId = singleCharacterBatch.characterId;
      return {
        authorizationId,
        increments: [{ characterId: singleCharacterBatch.characterId, delta }],
        generation: this.networkGeneration,
        sequence: this.writeSequence++,
      };
    }
    const pendingIds = this.pendingEntries().map(([characterId]) => characterId).sort((a, b) => a - b);
    if (pendingIds.length === 0) return null;
    let startIndex = 0;
    if (this.cursorAfterId !== undefined) {
      const next = pendingIds.findIndex((id) => id > this.cursorAfterId!);
      startIndex = next >= 0 ? next : 0;
    }
    const increments: ApplauseIncrement[] = [];
    let total = 0;
    let lastVisitedId = pendingIds[startIndex];
    for (let offset = 0; offset < pendingIds.length; offset += 1) {
      if (increments.length >= APPLAUSE_MAX_BATCH_CHARACTERS || total >= APPLAUSE_MAX_BATCH_DELTA) break;
      const characterId = pendingIds[(startIndex + offset) % pendingIds.length];
      const entry = this.entry(characterId);
      const delta = Math.min(entry.pending, APPLAUSE_MAX_BATCH_DELTA - total);
      if (delta <= 0) continue;
      this.transitionCharacter(characterId, (current) => {
        current.pending -= delta;
        current.inFlight += delta;
        this.quotaPending = Math.max(0, this.quotaPending - delta);
        this.quotaInFlight += delta;
      });
      increments.push({ characterId, delta });
      total += delta;
      lastVisitedId = characterId;
    }
    if (increments.length === 0) return null;
    this.notifyQuota();
    this.cursorAfterId = lastVisitedId;
    return { authorizationId, increments, generation: this.networkGeneration, sequence: this.writeSequence++ };
  }

  private drain(keepalive = false): void {
    if (this.networkWriteOutstanding || this.isWriteDisabled()) return;
    if (!keepalive && this.isHidden()) return;
    this.clearSchedulerTimers();
    const batch = this.sealBatch();
    if (!batch) {
      this.immediateDrainRequested = false;
      return;
    }
    this.networkWriteOutstanding = batch;
    fork(this.sendBatch(batch, keepalive));
  }

  private removeInFlight(batch: PendingBatch): void {
    const total = batch.increments.reduce((sum, increment) => sum + increment.delta, 0);
    this.quotaInFlight = Math.max(0, this.quotaInFlight - total);
    for (const increment of batch.increments) {
      this.transitionCharacter(increment.characterId, (entry) => {
        entry.inFlight = Math.max(0, entry.inFlight - increment.delta);
      });
    }
    this.notifyQuota();
  }

  private applyPostSuccess(batch: PendingBatch, response: ReturnType<typeof parseApplausePostResponse> & {}): void {
    const freshness = computeFreshness(
      response.appliedAt,
      0,
      response.periods,
      this.env,
      { rejectFutureTimestamp: false, budgetMs: 15_000 },
    );
    // Only this batch's generation may release inFlight. A stale 200 (e.g. after
    // service-cooldown generation bump + a newer batch sealed) must still merge
    // server counts via Math.max, but must not steal the newer batch's ownership.
    const ownsInFlight = batch.generation === this.networkGeneration;
    if (!freshness) {
      if (ownsInFlight) {
        this.removeInFlight(batch);
        // The 200 applied the batch, but its counts cannot be shown.
        this.emitNotice('applauseUnconfirmed', batchWrites(batch));
      } else {
        this.reportAbandonedWrite(batch, 'applauseUnconfirmed');
      }
      return;
    }
    if (ownsInFlight) {
      const total = batch.increments.reduce((sum, increment) => sum + increment.delta, 0);
      this.quotaInFlight = Math.max(0, this.quotaInFlight - total);
      this.notifyQuota();
    }
    for (const applied of response.applied) {
      this.transitionCharacter(applied.characterId, (entry) => {
        if (ownsInFlight) {
          entry.inFlight = Math.max(0, entry.inFlight - applied.delta);
        }
        this.mergeButtonAuthority(entry, {
          value: applied.counts.week,
          periodId: response.periods.week,
          authorityAtMs: freshness.authorityAtMs,
          deadlineMono: freshness.periodDeadlinesMono.week,
          boundaryDeadlineMono: freshness.periodBoundaryDeadlinesMono.week,
        });
        this.mergeStats(entry, response.periods, applied.counts, freshness);
        if (entry.deferredWeek && entry.deferredWeek.authorityAtMs <= freshness.authorityAtMs) {
          entry.deferredWeek = undefined;
        }
      });
    }
    this.patchWeeklyRankingFromPost(response.periods.week, response.applied, freshness);
    this.patchFullRankingFromPost(response.periods, response.applied, freshness);
    this.scheduleWeekBoundary();
  }

  private sendBatch(batch: PendingBatch, keepalive: boolean): Effect.Effect<void> {
    return Effect.gen({ self: this }, function* () {
      const init: RequestInit = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(encodeApplausePostRequest({ increments: batch.increments })),
        ...(keepalive ? { keepalive: true } : {}),
      };
      const response = keepalive
        ? yield* portStep(() => this.authorizationFetch('/api/v1/characters/applause', init))
        : yield* this.activeAuthorizationFetch('/api/v1/characters/applause', init);
      // A server-side script may have committed before a 5xx was produced or
      // its response was lost. The old quota can no longer remain authoritative.
      if (response.status >= 500 && batch.authorizationId === this.authorizationId) {
        this.markQuotaStale();
        for (const { characterId } of batch.increments) {
          this.markCharacterQuotaStale(characterId);
        }
      }
      if (response.status === 200) {
        // Successful writes are authoritative even if a concurrent GET 503/403
        // advanced networkGeneration and cleared optimistic state. Applying the
        // POST body restores server-confirmed counts instead of snapping back.
        const authorities = parseApplauseQuotaAuthorities(response.headers, this.env.monoNow());
        const parsed = parseApplausePostResponse(yield* safeJson(response), batch.increments);
        if (parsed) this.applyPostSuccess(batch, parsed);
        else if (batch.generation !== this.networkGeneration) {
          this.reportAbandonedWrite(batch, 'applauseUnconfirmed');
        } else {
          this.removeInFlight(batch);
          // A 200 whose body cannot be read still applied the batch.
          this.emitNotice('applauseUnconfirmed', batchWrites(batch));
          this.discardLongPressHeld();
        }
        // Counts are public and monotonic, so a stale account response can
        // still improve them. Quota and held work belong to the account that
        // issued the request and must never cross an auth-session boundary.
        if (batch.authorizationId !== this.authorizationId) return;
        if (authorities) {
          const accepted = this.acceptLocalAuthorities(authorities);
          const missingCharacterAuthority = batch.increments.some(
            ({ characterId }) => !accepted.characters.has(characterId),
          );
          if (accepted.account && this.quotaIsExhausted()) {
            // The successful batch is already committed. Only later pending
            // work is withdrawn when the authoritative soft gate reaches zero.
            const discarded = this.currentWrites(this.pendingCharacterIds());
            this.discardPending();
            this.emitNotice('dailyApplauseExhausted', discarded);
          } else {
            for (const { characterId } of batch.increments) {
              if (!this.characterQuotaIsExhausted(characterId)) continue;
              const discarded = this.currentWrites(this.pendingCharacterIds(characterId));
              this.discardPending(characterId);
              this.emitNotice('characterDailyApplauseExhausted', discarded);
            }
          }
          if (missingCharacterAuthority) {
            for (const { characterId } of batch.increments) {
              if (!accepted.characters.has(characterId)) this.markCharacterQuotaStale(characterId);
            }
            this.discardLongPressHeld((session) => (
              session.quotaGate !== 'released'
              && !accepted.characters.has(session.characterId)
            ));
          }
        } else {
          this.markQuotaStale();
          for (const { characterId } of batch.increments) {
            this.markCharacterQuotaStale(characterId);
          }
          this.discardLongPressHeld((session) => session.quotaGate !== 'released');
        }
        return;
      }
      if (response.status === 401) {
        if (batch.authorizationId === this.authorizationId) this.handleUnauthorized();
        return;
      }
      if (batch.generation !== this.networkGeneration) {
        this.reportAbandonedWrite(batch, abandonedWriteFailure(response.status));
        return;
      }
      if (response.status === 429) {
        const authorities = parseApplauseQuotaAuthorities(response.headers, this.env.monoNow());
        if (authorities) {
          const accepted = this.acceptLocalAuthorities(authorities);
          if (!accepted.account) {
            this.removeInFlight(batch);
            return;
          }
          if (this.quotaIsExhausted()) {
            const unsent = this.unsentWrites();
            this.clearAllOptimistic(false);
            this.emitNotice('dailyApplauseExhausted', [...batchWrites(batch), ...unsent]);
            return;
          }
          const exhaustedCharacterIds = batch.increments
            .map(({ characterId }) => characterId)
            .filter((characterId) => this.characterQuotaIsExhausted(characterId));
          if (exhaustedCharacterIds.length > 0) {
            this.removeInFlight(batch);
            for (const characterId of exhaustedCharacterIds) {
              const discarded = this.currentWrites(this.pendingCharacterIds(characterId));
              this.discardPending(characterId);
              this.emitNotice('characterDailyApplauseExhausted', [
                ...batchWrites(batch).filter((write) => write.characterId === characterId),
                ...discarded,
              ]);
            }
            // The script rejects the whole batch: the other characters' applause
            // was not counted either, and may succeed again on its own.
            this.reportActionFailure('applauseFailed', batchWrites(batch)
              .filter((write) => !exhaustedCharacterIds.includes(write.characterId)));
            return;
          }
        }
        const unsent = this.unsentWrites();
        this.clearAllOptimistic(false);
        this.setWriteCooldown(retryAfterSeconds(
          response,
          DEFAULT_RATE_COOLDOWN_SECONDS,
          this.env.wallNow(),
          APPLAUSE_MAX_WRITE_RETRY_AFTER_SECONDS,
        ));
        this.emitNotice('applauseTooFast', [...batchWrites(batch), ...unsent]);
      } else if (isServiceStatus(response.status)) {
        // A 5xx does not prove that the script did not commit the batch.
        this.enterServiceCooldown(
          response.status >= 500 ? 'applauseUnconfirmed' : 'applauseFailed',
          this.serviceCooldownSeconds(response),
          batchWrites(batch),
        );
      } else {
        const unsent = this.unsentWrites();
        this.clearAllOptimistic(false);
        this.emitNotice('applauseFailed', [...batchWrites(batch), ...unsent]);
      }
    }).pipe(
      Effect.catchDefect(Effect.fail),
      Effect.catch(() => Effect.sync(() => {
        // Fetch rejection/abort does not prove the server-side script did not run.
        if (batch.authorizationId === this.authorizationId) this.markQuotaStale();
        if (batch.authorizationId === this.authorizationId) {
          for (const { characterId } of batch.increments) {
            this.markCharacterQuotaStale(characterId);
          }
        }
        if (batch.generation === this.networkGeneration) {
          this.removeInFlight(batch);
          this.emitNotice('applauseUnconfirmed', batchWrites(batch));
          this.discardLongPressHeld();
        } else {
          this.reportAbandonedWrite(batch, 'applauseUnconfirmed');
        }
      })),
      Effect.ensuring(Effect.sync(() => {
        if (this.networkWriteOutstanding === batch) {
          this.networkWriteOutstanding = undefined;
        }
        if (this.pendingEntries().length === 0) {
          this.firstPendingMono = undefined;
          this.lastClickMono = undefined;
          this.immediateDrainRequested = false;
        }
        this.advanceLongPressSessions();
        if (!this.isHidden()) this.scheduleDrain();
      })),
    );
  }

  private discardPending(characterId?: number): void {
    let discarded = 0;
    for (const [entryCharacterId, entry] of this.entries) {
      if (characterId !== undefined && entryCharacterId !== characterId) continue;
      if (entry.pending === 0) continue;
      const pending = entry.pending;
      discarded += pending;
      this.quotaPending = Math.max(0, this.quotaPending - pending);
      this.transitionCharacter(entryCharacterId, (current) => {
        current.pending = 0;
      });
    }
    for (const [sessionId, session] of this.longPressSessions) {
      if (characterId !== undefined && session.characterId !== characterId) continue;
      const held = session.held;
      discarded += held;
      this.quotaPending = Math.max(0, this.quotaPending - held);
      this.transitionCharacter(session.characterId, () => {
        session.generated -= held;
        session.held = 0;
        this.longPressSessions.delete(sessionId);
        if (this.activeLongPressId === sessionId) this.activeLongPressId = undefined;
      });
    }
    if (characterId === undefined) {
      this.longPressSessions.clear();
      this.activeLongPressId = undefined;
      this.singleCharacterBatch = undefined;
    } else if (this.singleCharacterBatch?.characterId === characterId) {
      this.singleCharacterBatch = undefined;
    }
    if (this.pendingEntries().length === 0) {
      this.immediateDrainRequested = false;
      this.firstPendingMono = undefined;
      this.lastClickMono = undefined;
    }
    if (discarded > 0) {
      this.notifyQuota();
    }
  }

  private flushHiddenEpoch(trueUnload: boolean): void {
    this.clearSchedulerTimers();
    if (this.activeLongPressId !== undefined) {
      this.endLongPress(this.activeLongPressId);
    }
    if (!this.hiddenEpochFlushed) {
      this.hiddenEpochFlushed = true;
      // Single-flight: never stack keepalive on a live network write.
      if (!this.networkWriteOutstanding) this.drain(true);
    }
    if (trueUnload) {
      // The document may disappear before an outstanding keepalive response can
      // refresh persisted authority, so the next page session must restore only
      // the request marker rather than the pre-write quota snapshot.
      if (this.networkWriteOutstanding) this.markQuotaStale();
      this.discardPending();
    }
  }

  startLifecycle = (): (() => void) => {
    if (this.lifecycleCleanup || typeof document === 'undefined' || typeof window === 'undefined') {
      return this.lifecycleCleanup ?? (() => undefined);
    }
    const onQuotaBroadcast = (event: MessageEvent) => this.acceptQuotaBroadcast(event);
    try {
      this.quotaChannel = this.env.createBroadcastChannel?.(APPLAUSE_QUOTA_CHANNEL_NAME);
      this.quotaChannel?.addEventListener('message', onQuotaBroadcast);
    } catch {
      this.quotaChannel = undefined;
    }
    this.scheduleQuotaReset();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        this.flushHiddenEpoch(false);
      } else {
        this.hiddenEpochFlushed = false;
        this.expireQuotaIfNeeded(true);
        this.expireWeekState();
        this.scheduleDrain();
      }
    };
    const onPageHide = (event: PageTransitionEvent) => this.flushHiddenEpoch(!event.persisted);
    const onPageShow = () => {
      this.hiddenEpochFlushed = false;
      this.expireQuotaIfNeeded(true);
      this.expireWeekState();
      this.scheduleDrain();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    this.lifecycleCleanup = () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      this.clearSchedulerTimers();
      this.cooldownTimer.clear();
      this.weekBoundaryTimer.clear();
      this.clearQuotaResetTimer();
      this.quotaChannel?.removeEventListener('message', onQuotaBroadcast);
      this.quotaChannel?.close();
      this.quotaChannel = undefined;
      this.lifecycleCleanup = undefined;
    };
    return this.lifecycleCleanup;
  };
}
