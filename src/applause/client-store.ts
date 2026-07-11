import {
  APPLAUSE_FULL_CHAIN_FRESH_MS,
  APPLAUSE_MAX_WRITE_RETRY_AFTER_SECONDS,
  APPLAUSE_ORIGIN_AGE_HEADER,
  APPLAUSE_PERIOD_KEYS,
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseCounts,
  type ApplauseIncrement,
  type ApplausePeriodKey,
  type ApplausePeriods,
} from './contracts';
import {
  parseApplausePostResponse,
  parseApplauseRankingResponse,
  parseApplauseWeeklyResponse,
  parseCanonicalIsoTimestamp,
} from './client-response';
import { getApplausePeriodEndMs } from './periods';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getActiveApplauseCharacterById,
} from './registry';
import { rankApplauseCounts, rankApplauseDimension } from './ranking';
import type {
  ApplauseAuthority,
  ApplauseCharacterSnapshot,
  ApplauseClientEnvironment,
  ApplauseGlobalSnapshot,
  ApplauseNotice,
  ApplausePeriodAuthority,
  ApplauseReadState,
  ApplauseRankingSnapshot,
  ApplauseStorePort,
  ApplauseWeeklyRankingSnapshot,
} from './client-store-contract';

export type {
  ApplauseAuthority,
  ApplauseCharacterSnapshot,
  ApplauseClientEnvironment,
  ApplauseGlobalSnapshot,
  ApplauseNotice,
  ApplausePeriodAuthority,
  ApplauseReadState,
  ApplauseRankingSnapshot,
  ApplauseStorePort,
  ApplauseWeeklyRankingSnapshot,
} from './client-store-contract';

const ACTIVE_REQUEST_TIMEOUT_MS = 10_000;
const IDLE_FLUSH_MS = 1_000;
const MAX_FLUSH_MS = 3_000;
const MAX_BATCH_CHARACTERS = 50;
const MAX_BATCH_DELTA = 200;
const MAX_CHARACTER_DELTA = 100;
const SERVICE_COOLDOWN_SECONDS = 60;
const DEFAULT_RATE_COOLDOWN_SECONDS = 10;
const MAX_READ_RETRY_AFTER_SECONDS = 86_400;
const NOTICE_DEDUPE_MS = 10_000;

type Timer = ReturnType<typeof globalThis.setTimeout>;

type Freshness = {
  authorityAtMs: number;
  serverAtReceiptMs: number;
  totalDeadlineMono: number;
  periodDeadlinesMono: Record<ApplausePeriodKey, number>;
  periodBoundaryDeadlinesMono: Record<ApplausePeriodKey, number>;
};

type FreshnessOptions = {
  rejectFutureTimestamp: boolean;
};

type CharacterEntry = {
  buttonWeek?: ApplausePeriodAuthority;
  pending: number;
  inFlight: number;
  revision: number;
  candidate?: ApplausePeriodAuthority;
  readState: ApplauseReadState;
  statsTotal?: ApplauseAuthority;
  periods: Partial<Record<ApplausePeriodKey, ApplausePeriodAuthority>>;
};

type PendingBatch = {
  increments: ApplauseIncrement[];
  generation: number;
};

function defaultMonoNow(): number {
  return typeof performance === 'undefined' ? Date.now() : performance.now();
}

const defaultEnvironment: ApplauseClientEnvironment = {
  fetch: (...args) => globalThis.fetch(...args),
  wallNow: Date.now,
  monoNow: defaultMonoNow,
  setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
  clearTimeout: (timer) => globalThis.clearTimeout(timer),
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

function computeFreshness(
  timestamp: string,
  cacheAgeMs: number,
  periods: Partial<ApplausePeriods> | undefined,
  env: ApplauseClientEnvironment,
  options: FreshnessOptions,
): Freshness | null {
  const authorityAtMs = parseCanonicalIsoTimestamp(timestamp);
  if (authorityAtMs === null) return null;
  const receiptWallMs = env.wallNow();
  const receiptMono = env.monoNow();
  if (
    options.rejectFutureTimestamp
    && Number.isFinite(receiptWallMs)
    && authorityAtMs > receiptWallMs
  ) return null;
  const wallAgeMs = Number.isFinite(receiptWallMs) && receiptWallMs >= authorityAtMs
    ? receiptWallMs - authorityAtMs
    : 0;
  const observedAgeMs = Math.max(cacheAgeMs, wallAgeMs);
  const remainingMs = Math.min(
    APPLAUSE_FULL_CHAIN_FRESH_MS,
    APPLAUSE_FULL_CHAIN_FRESH_MS - observedAgeMs,
  );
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

function safeJson(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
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

function isServiceStatus(status: number): boolean {
  return status === 403 || status === 503 || status >= 500;
}

function addSafely(base: number | undefined, delta: number): number | undefined {
  if (base === undefined) return undefined;
  const result = base + delta;
  return Number.isSafeInteger(result) ? result : Number.MAX_SAFE_INTEGER;
}

export class ApplauseStore implements ApplauseStorePort {
  private readonly entries = new Map<number, CharacterEntry>();
  private readonly characterListeners = new Map<number, Set<() => void>>();
  private readonly globalListeners = new Set<() => void>();
  private readonly weeklyRankingListeners = new Set<() => void>();
  private readonly rankingListeners = new Set<() => void>();
  private readonly characterSnapshotCache = new Map<number, ApplauseCharacterSnapshot>();
  private globalSnapshotCache?: ApplauseGlobalSnapshot;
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
  private idleTimer?: Timer;
  private maxTimer?: Timer;
  private cooldownTimer?: Timer;
  private weekBoundaryTimer?: Timer;
  private firstPendingMono?: number;
  private lastClickMono?: number;
  private cursorAfterId?: number;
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

  constructor(private readonly env: ApplauseClientEnvironment = defaultEnvironment) {}

  getMonoNow = (): number => this.env.monoNow();

  private entry(characterId: number): CharacterEntry {
    let entry = this.entries.get(characterId);
    if (!entry) {
      entry = emptyEntry();
      this.entries.set(characterId, entry);
    }
    return entry;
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

  getWeeklyRankingSnapshot = (): ApplauseWeeklyRankingSnapshot => this.weeklyRankingSnapshot;

  getRankingSnapshot = (): ApplauseRankingSnapshot => this.rankingSnapshot;

  getCharacterSnapshot = (characterId: number): ApplauseCharacterSnapshot => {
    const cached = this.characterSnapshotCache.get(characterId);
    if (cached) return cached;
    const entry = this.entry(characterId);
    const now = this.env.monoNow();
    const buttonWeek = currentButtonWeek(entry, now);
    const optimisticDelta = entry.pending + entry.inFlight;
    const snapshot: ApplauseCharacterSnapshot = {
      characterId,
      confirmedWeek: buttonWeek?.value,
      weekId: buttonWeek?.periodId,
      optimisticDelta,
      displayWeek: addSafely(buttonWeek?.value, optimisticDelta),
      readState: entry.readState,
      writeDisabled: this.isWriteDisabled(),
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
    if (this.globalSnapshotCache) return this.globalSnapshotCache;
    this.globalSnapshotCache = {
      writeDisabled: this.isWriteDisabled(),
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
    return this.env.monoNow() < this.writeDisabledUntilMono;
  }

  private isReadDisabled(): boolean {
    return this.env.monoNow() < this.readDisabledUntilMono;
  }

  private emitNotice(message: ApplauseNotice['message']): void {
    const now = this.env.monoNow();
    if (this.lastNotice?.message === message && now - this.lastNotice.atMono < NOTICE_DEDUPE_MS) return;
    this.lastNotice = { message, atMono: now };
    this.noticeSequence += 1;
    this.notice = { id: this.noticeSequence, message };
    this.notifyGlobal();
  }

  private scheduleCooldownNotification(): void {
    if (this.cooldownTimer) this.env.clearTimeout(this.cooldownTimer);
    const now = this.env.monoNow();
    const futureDeadlines = [this.writeDisabledUntilMono, this.readDisabledUntilMono]
      .filter((deadline) => deadline > now);
    if (futureDeadlines.length === 0) {
      this.cooldownTimer = undefined;
      this.notifyGlobal();
      return;
    }
    const deadline = Math.min(...futureDeadlines);
    this.cooldownTimer = this.env.setTimeout(() => {
      this.cooldownTimer = undefined;
      this.scheduleCooldownNotification();
    }, Math.max(0, deadline - now));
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
    if (this.idleTimer) this.env.clearTimeout(this.idleTimer);
    if (this.maxTimer) this.env.clearTimeout(this.maxTimer);
    this.idleTimer = undefined;
    this.maxTimer = undefined;
  }

  private clearAllOptimistic(invalidateNetwork: boolean): void {
    this.clearSchedulerTimers();
    this.firstPendingMono = undefined;
    this.lastClickMono = undefined;
    for (const [characterId, entry] of this.entries) {
      if (entry.pending === 0 && entry.inFlight === 0) continue;
      entry.pending = 0;
      entry.inFlight = 0;
      this.applyCandidateIfReady(entry);
      this.notifyCharacter(characterId);
    }
    // Intentionally leave networkWriteOutstanding: a live fetch must still
    // occupy the single-flight slot until it settles (spec: at most one POST).
    if (invalidateNetwork) this.networkGeneration += 1;
  }

  private enterServiceCooldown(retryAfterSeconds = SERVICE_COOLDOWN_SECONDS): void {
    const seconds = Math.min(
      SERVICE_COOLDOWN_SECONDS,
      Math.max(1, retryAfterSeconds),
    );
    this.clearAllOptimistic(true);
    this.readDisabledUntilMono = Math.max(
      this.readDisabledUntilMono,
      this.env.monoNow() + seconds * 1000,
    );
    this.setWriteCooldown(seconds);
    this.markWeeklyReadFailed();
    this.markRankingReadFailed();
    this.emitNotice('点赞失败');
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

  private storeCandidate(entry: CharacterEntry, authority: ApplausePeriodAuthority): void {
    const current = entry.candidate;
    if (!current) {
      entry.candidate = { ...authority };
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
      entry.candidate = { ...authority };
    }
  }

  private applyCandidateIfReady(entry: CharacterEntry): void {
    if (!entry.candidate || entry.pending > 0 || entry.inFlight > 0) return;
    this.mergeButtonAuthority(entry, entry.candidate);
    entry.candidate = undefined;
  }

  private applyGetWeek(
    characterId: number,
    week: number,
    weekId: string,
    freshness: Freshness,
    revisionAtStart: number,
  ): void {
    const entry = this.entry(characterId);
    const authority = {
      value: week,
      periodId: weekId,
      authorityAtMs: freshness.authorityAtMs,
      deadlineMono: freshness.periodDeadlinesMono.week,
      boundaryDeadlineMono: freshness.periodBoundaryDeadlinesMono.week,
    };
    if (entry.revision !== revisionAtStart || entry.pending > 0 || entry.inFlight > 0) {
      this.storeCandidate(entry, authority);
    } else {
      this.mergeButtonAuthority(entry, authority);
    }
    entry.readState = 'ready';
    this.notifyCharacter(characterId);
  }

  private async activeFetch(input: string, init?: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = this.env.setTimeout(() => controller.abort(), ACTIVE_REQUEST_TIMEOUT_MS);
    try {
      return await this.env.fetch(input, { ...init, signal: controller.signal });
    } finally {
      this.env.clearTimeout(timer);
    }
  }

  private scheduleWeekBoundary(): void {
    if (this.weekBoundaryTimer) this.env.clearTimeout(this.weekBoundaryTimer);
    this.weekBoundaryTimer = undefined;
    const now = this.env.monoNow();
    const deadlines = [
      ...Array.from(this.entries.values(), (entry) => entry.buttonWeek?.boundaryDeadlineMono),
      ...Array.from(this.entries.values(), (entry) => entry.candidate?.boundaryDeadlineMono),
      this.weeklyRankingSnapshot.boundaryDeadlineMono,
    ].filter((deadline): deadline is number => typeof deadline === 'number' && deadline > now);
    if (deadlines.length === 0) return;
    this.weekBoundaryTimer = this.env.setTimeout(() => {
      this.weekBoundaryTimer = undefined;
      this.expireWeekState();
    }, Math.max(0, Math.min(...deadlines) - now));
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
      if (entry.candidate && entry.candidate.boundaryDeadlineMono <= now) {
        entry.candidate = undefined;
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
      void this.ensureWeeklyRanking();
    }
    this.scheduleWeekBoundary();
  }

  registerWeeklyConsumer = (): (() => void) => {
    this.weeklyConsumerCount += 1;
    void this.ensureWeeklyRanking();
    return () => {
      this.weeklyConsumerCount = Math.max(0, this.weeklyConsumerCount - 1);
    };
  };

  registerCharacterConsumer = (_characterId: number): (() => void) => this.registerWeeklyConsumer();

  ensureWeeklyRanking = (): Promise<void> => {
    const now = this.env.monoNow();
    if (
      (this.weeklyRankingSnapshot.freshDeadlineMono ?? 0) > now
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
    const request = this.fetchWeekly(revisions, generation).finally(() => {
      if (this.weeklyRequest === request) this.weeklyRequest = undefined;
    });
    this.weeklyRequest = request;
    return request;
  };

  private async fetchWeekly(revisions: ReadonlyMap<number, number>, generation: number): Promise<void> {
    try {
      const response = await this.activeFetch('/api/v1/characters/applause/rankings/weekly');
      if (generation !== this.networkGeneration) return;
      if (response.status === 200) {
        const parsed = parseApplauseWeeklyResponse(await safeJson(response));
        const freshness = parsed
          ? computeFreshness(
            parsed.asOf,
            responseCacheAgeMs(response),
            parsed.periods,
            this.env,
            { rejectFutureTimestamp: true },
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
        this.publishNewerWeeklySnapshot(counts, parsed.periods.week, freshness);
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
        this.enterServiceCooldown(this.serviceCooldownSeconds(response));
        return;
      }
      this.markWeeklyReadFailed();
    } catch {
      if (generation === this.networkGeneration) this.markWeeklyReadFailed();
    }
  }

  private publishNewerWeeklySnapshot(
    counts: ReadonlyMap<number, number>,
    weekId: string,
    freshness: Freshness,
  ): void {
    const current = this.weeklyRankingSnapshot;
    const currentAuthorityAtMs = current.authorityAtMs;
    if (currentAuthorityAtMs !== undefined && freshness.authorityAtMs <= currentAuthorityAtMs) {
      if (current.refreshing) {
        this.publishWeeklyRanking({ ...current, refreshing: false });
      }
      return;
    }

    let mergedCounts = counts;
    if (current.counts && current.weekId === weekId) {
      const merged = new Map<number, number>();
      for (const characterId of new Set([...counts.keys(), ...current.counts.keys()])) {
        merged.set(
          characterId,
          Math.max(counts.get(characterId) ?? 0, current.counts.get(characterId) ?? 0),
        );
      }
      mergedCounts = merged;
    }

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
    const now = this.env.monoNow();
    if (
      (this.rankingSnapshot.freshDeadlineMono ?? 0) > now
      && APPLAUSE_PERIOD_KEYS.every((period) => (
        (this.rankingSnapshot.periodBoundaryDeadlinesMono?.[period] ?? 0) > now
      ))
    ) return Promise.resolve();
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
    const request = this.fetchRankings(revisions, generation).finally(() => {
      if (this.rankingRequest === request) this.rankingRequest = undefined;
    });
    this.rankingRequest = request;
    return request;
  };

  private async fetchRankings(revisions: ReadonlyMap<number, number>, generation: number): Promise<void> {
    try {
      const response = await this.activeFetch('/api/v1/characters/applause/rankings');
      if (generation !== this.networkGeneration) return;
      if (response.status === 200) {
        const parsed = parseApplauseRankingResponse(await safeJson(response));
        const freshness = parsed
          ? computeFreshness(
            parsed.asOf,
            responseCacheAgeMs(response),
            parsed.periods,
            this.env,
            { rejectFutureTimestamp: true },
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

        this.publishNewerFullRankingSnapshot(counts, parsed.periods, freshness);

        if (freshness.periodBoundaryDeadlinesMono.week > this.env.monoNow()) {
          this.publishNewerWeeklySnapshot(
            new Map(parsed.characters.map((character) => [
              character.characterId,
              character.counts.week,
            ])),
            parsed.periods.week,
            freshness,
          );
        }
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
        this.enterServiceCooldown(this.serviceCooldownSeconds(response));
        return;
      }
      this.markRankingReadFailed();
    } catch {
      if (generation === this.networkGeneration) this.markRankingReadFailed();
    }
  }

  applaud = (characterId: number): boolean => {
    if (!getActiveApplauseCharacterById(characterId) || this.isWriteDisabled()) return false;
    const entry = this.entry(characterId);
    const confirmedWeek = currentButtonWeek(entry, this.env.monoNow())?.value ?? 0;
    const current = confirmedWeek + entry.pending + entry.inFlight;
    if (!Number.isSafeInteger(current) || current >= Number.MAX_SAFE_INTEGER) {
      this.emitNotice('点赞失败');
      return false;
    }
    entry.pending += 1;
    entry.revision += 1;
    const now = this.env.monoNow();
    this.firstPendingMono ??= now;
    this.lastClickMono = now;
    this.notifyCharacter(characterId);
    if (this.batchLimitReached()) {
      this.clearSchedulerTimers();
      void this.drain();
    } else {
      this.scheduleDrain();
    }
    return true;
  };

  private pendingEntries(): Array<[number, CharacterEntry]> {
    return Array.from(this.entries.entries()).filter(([, entry]) => entry.pending > 0);
  }

  private batchLimitReached(): boolean {
    const pending = this.pendingEntries();
    return pending.length >= MAX_BATCH_CHARACTERS
      || pending.some(([, entry]) => entry.pending >= MAX_CHARACTER_DELTA)
      || pending.reduce((sum, [, entry]) => sum + entry.pending, 0) >= MAX_BATCH_DELTA;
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
    const now = this.env.monoNow();
    const idleDelay = Math.max(0, IDLE_FLUSH_MS - (now - (this.lastClickMono ?? now)));
    const maxDelay = Math.max(0, MAX_FLUSH_MS - (now - (this.firstPendingMono ?? now)));
    if (this.idleTimer) this.env.clearTimeout(this.idleTimer);
    this.idleTimer = this.env.setTimeout(() => {
      this.idleTimer = undefined;
      void this.drain();
    }, idleDelay);
    if (!this.maxTimer) {
      this.maxTimer = this.env.setTimeout(() => {
        this.maxTimer = undefined;
        void this.drain();
      }, maxDelay);
    }
  }

  private sealBatch(): PendingBatch | null {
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
      if (increments.length >= MAX_BATCH_CHARACTERS || total >= MAX_BATCH_DELTA) break;
      const characterId = pendingIds[(startIndex + offset) % pendingIds.length];
      const entry = this.entry(characterId);
      const delta = Math.min(entry.pending, MAX_CHARACTER_DELTA, MAX_BATCH_DELTA - total);
      if (delta <= 0) continue;
      entry.pending -= delta;
      entry.inFlight += delta;
      increments.push({ characterId, delta });
      total += delta;
      lastVisitedId = characterId;
      this.notifyCharacter(characterId);
    }
    if (increments.length === 0) return null;
    this.cursorAfterId = lastVisitedId;
    return { increments, generation: this.networkGeneration };
  }

  private async drain(keepalive = false): Promise<void> {
    if (this.networkWriteOutstanding || this.isWriteDisabled()) return;
    if (!keepalive && this.isHidden()) return;
    this.clearSchedulerTimers();
    const batch = this.sealBatch();
    if (!batch) return;
    this.networkWriteOutstanding = batch;
    await this.sendBatch(batch, keepalive);
  }

  private removeInFlight(batch: PendingBatch): void {
    for (const increment of batch.increments) {
      const entry = this.entry(increment.characterId);
      entry.inFlight = Math.max(0, entry.inFlight - increment.delta);
      this.applyCandidateIfReady(entry);
      this.notifyCharacter(increment.characterId);
    }
  }

  private applyPostSuccess(batch: PendingBatch, response: ReturnType<typeof parseApplausePostResponse> & {}): void {
    const freshness = computeFreshness(
      response.appliedAt,
      0,
      response.periods,
      this.env,
      { rejectFutureTimestamp: false },
    );
    // Only this batch's generation may release inFlight. A stale 200 (e.g. after
    // service-cooldown generation bump + a newer batch sealed) must still merge
    // server counts via Math.max, but must not steal the newer batch's ownership.
    const ownsInFlight = batch.generation === this.networkGeneration;
    if (!freshness) {
      if (ownsInFlight) {
        this.removeInFlight(batch);
        this.emitNotice('点赞失败');
      }
      return;
    }
    for (const applied of response.applied) {
      const entry = this.entry(applied.characterId);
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
      if (entry.candidate && entry.candidate.authorityAtMs <= freshness.authorityAtMs) {
        entry.candidate = undefined;
      }
      this.applyCandidateIfReady(entry);
      this.notifyCharacter(applied.characterId);
    }
    this.patchWeeklyRankingFromPost(response.periods.week, response.applied, freshness);
    this.patchFullRankingFromPost(response.periods, response.applied, freshness);
    this.scheduleWeekBoundary();
  }

  private async sendBatch(batch: PendingBatch, keepalive: boolean): Promise<void> {
    try {
      const init: RequestInit = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schemaVersion: APPLAUSE_SCHEMA_VERSION, increments: batch.increments }),
        ...(keepalive ? { keepalive: true } : {}),
      };
      const response = keepalive
        ? await this.env.fetch('/api/v1/characters/applause', init)
        : await this.activeFetch('/api/v1/characters/applause', init);
      if (response.status === 200) {
        // Successful writes are authoritative even if a concurrent GET 503/403
        // advanced networkGeneration and cleared optimistic state. Applying the
        // POST body restores server-confirmed counts instead of snapping back.
        const parsed = parseApplausePostResponse(await safeJson(response), batch.increments);
        if (parsed) this.applyPostSuccess(batch, parsed);
        else if (batch.generation === this.networkGeneration) {
          this.removeInFlight(batch);
          this.emitNotice('点赞失败');
        }
        return;
      }
      if (batch.generation !== this.networkGeneration) return;
      if (response.status === 429) {
        this.clearAllOptimistic(false);
        this.setWriteCooldown(retryAfterSeconds(
          response,
          DEFAULT_RATE_COOLDOWN_SECONDS,
          this.env.wallNow(),
          APPLAUSE_MAX_WRITE_RETRY_AFTER_SECONDS,
        ));
        this.emitNotice('点赞太快了，请稍后再试');
      } else if (isServiceStatus(response.status)) {
        this.enterServiceCooldown(this.serviceCooldownSeconds(response));
      } else {
        this.clearAllOptimistic(false);
        this.emitNotice('点赞失败');
      }
    } catch {
      if (batch.generation === this.networkGeneration) {
        this.removeInFlight(batch);
        this.emitNotice('点赞失败');
      }
    } finally {
      if (this.networkWriteOutstanding === batch) {
        this.networkWriteOutstanding = undefined;
      }
      if (this.pendingEntries().length === 0) {
        this.firstPendingMono = undefined;
        this.lastClickMono = undefined;
      }
      if (!this.isHidden()) this.scheduleDrain();
    }
  }

  private discardPending(): void {
    for (const [characterId, entry] of this.entries) {
      if (entry.pending === 0) continue;
      entry.pending = 0;
      this.applyCandidateIfReady(entry);
      this.notifyCharacter(characterId);
    }
    this.firstPendingMono = undefined;
    this.lastClickMono = undefined;
  }

  private flushHiddenEpoch(trueUnload: boolean): void {
    this.clearSchedulerTimers();
    if (!this.hiddenEpochFlushed) {
      this.hiddenEpochFlushed = true;
      // Single-flight: never stack keepalive on a live network write.
      if (!this.networkWriteOutstanding) void this.drain(true);
    }
    if (trueUnload) this.discardPending();
  }

  startLifecycle = (): (() => void) => {
    if (this.lifecycleCleanup || typeof document === 'undefined' || typeof window === 'undefined') {
      return this.lifecycleCleanup ?? (() => undefined);
    }
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        this.flushHiddenEpoch(false);
      } else {
        this.hiddenEpochFlushed = false;
        this.expireWeekState();
        this.scheduleDrain();
      }
    };
    const onPageHide = (event: PageTransitionEvent) => this.flushHiddenEpoch(!event.persisted);
    const onPageShow = () => {
      this.hiddenEpochFlushed = false;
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
      if (this.cooldownTimer) this.env.clearTimeout(this.cooldownTimer);
      this.cooldownTimer = undefined;
      if (this.weekBoundaryTimer) this.env.clearTimeout(this.weekBoundaryTimer);
      this.weekBoundaryTimer = undefined;
      this.lifecycleCleanup = undefined;
    };
    return this.lifecycleCleanup;
  };
}
