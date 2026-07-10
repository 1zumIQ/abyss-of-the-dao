import {
  APPLAUSE_PERIOD_KEYS,
  APPLAUSE_SCHEMA_VERSION,
  type ApplauseCounts,
  type ApplauseIncrement,
  type ApplausePeriodKey,
  type ApplausePeriods,
} from './contracts';
import {
  parseApplauseBulkResponse,
  parseApplauseCharacterResponse,
  parseApplausePostResponse,
  parseCanonicalIsoTimestamp,
} from './client-response';
import { getApplausePeriodEndMs } from './periods';
import {
  ACTIVE_APPLAUSE_CHARACTERS,
  getActiveApplauseCharacterById,
  type ApplauseCharacterIdentity,
} from './registry';

const FULL_CHAIN_FRESH_MS = 60_000;
const ACTIVE_REQUEST_TIMEOUT_MS = 10_000;
const IDLE_FLUSH_MS = 1_000;
const MAX_FLUSH_MS = 3_000;
const MAX_BATCH_CHARACTERS = 50;
const MAX_BATCH_DELTA = 200;
const MAX_CHARACTER_DELTA = 100;
const SERVICE_COOLDOWN_SECONDS = 60;
const DEFAULT_RATE_COOLDOWN_SECONDS = 10;
const MAX_RETRY_AFTER_SECONDS = 86_400;
const NOTICE_DEDUPE_MS = 10_000;

type Timer = ReturnType<typeof globalThis.setTimeout>;
type ReadState = 'idle' | 'loading' | 'ready' | 'failed';

type Freshness = {
  authorityAtMs: number;
  serverAtReceiptMs: number;
  totalDeadlineMono: number;
  periodDeadlinesMono: Record<ApplausePeriodKey, number>;
  periodBoundaryDeadlinesMono: Record<ApplausePeriodKey, number>;
};

export type ApplauseAuthority = {
  value: number;
  authorityAtMs: number;
  deadlineMono: number;
};

export type ApplausePeriodAuthority = ApplauseAuthority & {
  periodId: string;
  boundaryDeadlineMono: number;
};

type CharacterEntry = {
  buttonWeek?: ApplausePeriodAuthority;
  pending: number;
  inFlight: number;
  revision: number;
  candidate?: ApplausePeriodAuthority;
  readState: ReadState;
  statsTotal?: ApplauseAuthority;
  periods: Partial<Record<ApplausePeriodKey, ApplausePeriodAuthority>>;
};

export type ApplauseCharacterSnapshot = {
  characterId: number;
  confirmedWeek?: number;
  weekId?: string;
  optimisticDelta: number;
  displayWeek?: number;
  readState: ReadState;
  writeDisabled: boolean;
  writeDisabledUntilMono: number;
  statsTotal?: ApplauseAuthority;
  periods: Partial<Record<ApplausePeriodKey, ApplausePeriodAuthority>>;
};

export type ApplauseWeeklyRankingSnapshot = {
  state: ReadState;
  weekId?: string;
  counts?: ReadonlyMap<number, number>;
  authorityAtMs?: number;
  freshDeadlineMono?: number;
  boundaryDeadlineMono?: number;
};

export type ApplauseNotice = {
  id: number;
  message: '点赞太快了，请稍后再试' | '点赞失败';
};

export type ApplauseGlobalSnapshot = {
  writeDisabled: boolean;
  writeDisabledUntilMono: number;
  readDisabled: boolean;
  readDisabledUntilMono: number;
  notice?: ApplauseNotice;
};

type PendingBatch = {
  increments: ApplauseIncrement[];
  generation: number;
};

export type ApplauseClientEnvironment = {
  fetch: typeof globalThis.fetch;
  wallNow: () => number;
  monoNow: () => number;
  setTimeout: (callback: () => void, delayMs: number) => Timer;
  clearTimeout: (timer: Timer) => void;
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

function computeFreshness(
  timestamp: string,
  ageHeader: string | null,
  periods: Partial<ApplausePeriods> | undefined,
  env: ApplauseClientEnvironment,
): Freshness | null {
  const authorityAtMs = parseCanonicalIsoTimestamp(timestamp);
  if (authorityAtMs === null) return null;
  const receiptWallMs = env.wallNow();
  const receiptMono = env.monoNow();
  const wallAgeMs = Number.isFinite(receiptWallMs) && receiptWallMs >= authorityAtMs
    ? receiptWallMs - authorityAtMs
    : 0;
  const observedAgeMs = Math.max(parseAgeMs(ageHeader), wallAgeMs);
  const remainingMs = Math.max(0, Math.min(FULL_CHAIN_FRESH_MS, FULL_CHAIN_FRESH_MS - observedAgeMs));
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

function retryAfterSeconds(response: Response, fallback: number, wallNowMs: number): number {
  const raw = response.headers.get('Retry-After')?.trim();
  let seconds = Number.NaN;
  if (raw && /^\d+$/.test(raw)) {
    seconds = Number(raw);
  } else if (raw) {
    const at = Date.parse(raw);
    if (Number.isFinite(at)) seconds = Math.ceil((at - wallNowMs) / 1000);
  }
  if (!Number.isFinite(seconds) || seconds <= 0) return fallback;
  return Math.min(MAX_RETRY_AFTER_SECONDS, Math.ceil(seconds));
}

function isServiceStatus(status: number): boolean {
  return status === 403 || status === 503 || status >= 500;
}

function addSafely(base: number | undefined, delta: number): number | undefined {
  if (base === undefined) return undefined;
  const result = base + delta;
  return Number.isSafeInteger(result) ? result : Number.MAX_SAFE_INTEGER;
}

export class ApplauseStore {
  private readonly entries = new Map<number, CharacterEntry>();
  private readonly characterListeners = new Map<number, Set<() => void>>();
  private readonly globalListeners = new Set<() => void>();
  private readonly weeklyRankingListeners = new Set<() => void>();
  private readonly characterSnapshotCache = new Map<number, ApplauseCharacterSnapshot>();
  private globalSnapshotCache?: ApplauseGlobalSnapshot;
  private weeklyRankingSnapshot: ApplauseWeeklyRankingSnapshot = { state: 'idle' };
  private bulkRequest?: Promise<void>;
  private readonly singleRequests = new Map<number, Promise<void>>();
  private bulkFreshDeadlineMono = 0;
  private bulkConsumerCount = 0;
  private readonly characterConsumerCounts = new Map<number, number>();
  private idleTimer?: Timer;
  private maxTimer?: Timer;
  private cooldownTimer?: Timer;
  private weekBoundaryTimer?: Timer;
  private firstPendingMono?: number;
  private lastClickMono?: number;
  private cursorAfterId?: number;
  private inFlightBatch?: PendingBatch;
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

  getWeeklyRankingSnapshot = (): ApplauseWeeklyRankingSnapshot => this.weeklyRankingSnapshot;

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
    this.weeklyRankingSnapshot = snapshot;
    this.weeklyRankingListeners.forEach((listener) => listener());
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
    this.inFlightBatch = undefined;
    if (invalidateNetwork) this.networkGeneration += 1;
  }

  private enterServiceCooldown(): void {
    this.clearAllOptimistic(true);
    this.readDisabledUntilMono = Math.max(
      this.readDisabledUntilMono,
      this.env.monoNow() + SERVICE_COOLDOWN_SECONDS * 1000,
    );
    this.setWriteCooldown(SERVICE_COOLDOWN_SECONDS);
    this.emitNotice('点赞失败');
  }

  private markBulkReadFailed(): void {
    for (const character of ACTIVE_APPLAUSE_CHARACTERS) {
      const entry = this.entry(character.characterId);
      if (currentButtonWeek(entry, this.env.monoNow())) continue;
      entry.readState = 'failed';
      this.notifyCharacter(character.characterId);
    }
    this.publishWeeklyRanking({ state: 'failed' });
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

  private applySingleGet(
    character: ApplauseCharacterIdentity,
    response: ReturnType<typeof parseApplauseCharacterResponse> & {},
    freshness: Freshness,
    revisionAtStart: number,
  ): void {
    const entry = this.entry(character.characterId);
    this.mergeStats(entry, response.periods, response.counts, freshness);
    const buttonAuthority = {
      value: response.counts.week,
      periodId: response.periods.week,
      authorityAtMs: freshness.authorityAtMs,
      deadlineMono: freshness.periodDeadlinesMono.week,
      boundaryDeadlineMono: freshness.periodBoundaryDeadlinesMono.week,
    };
    const hasCurrentWeek = buttonAuthority.boundaryDeadlineMono > this.env.monoNow();
    if (hasCurrentWeek) {
      if (entry.revision !== revisionAtStart || entry.pending > 0 || entry.inFlight > 0) {
        this.storeCandidate(entry, buttonAuthority);
      } else {
        this.mergeButtonAuthority(entry, buttonAuthority);
      }
    }
    entry.readState = hasCurrentWeek ? 'ready' : 'failed';
    this.notifyCharacter(character.characterId);
    this.scheduleWeekBoundary();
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
      this.bulkFreshDeadlineMono = 0;
      this.publishWeeklyRanking({ state: 'idle' });
    }

    if (rankingExpired || buttonExpired) {
      if (this.bulkConsumerCount > 0) {
        void this.ensureBulk();
      } else {
        for (const characterId of this.characterConsumerCounts.keys()) {
          void this.ensureCharacter(characterId);
        }
      }
    }
    this.scheduleWeekBoundary();
  }

  registerBulkConsumer = (): (() => void) => {
    this.bulkConsumerCount += 1;
    void this.ensureBulk();
    return () => {
      this.bulkConsumerCount = Math.max(0, this.bulkConsumerCount - 1);
    };
  };

  registerCharacterConsumer = (characterId: number): (() => void) => {
    this.characterConsumerCounts.set(characterId, (this.characterConsumerCounts.get(characterId) ?? 0) + 1);
    void this.ensureCharacter(characterId);
    return () => {
      const next = (this.characterConsumerCounts.get(characterId) ?? 1) - 1;
      if (next > 0) this.characterConsumerCounts.set(characterId, next);
      else this.characterConsumerCounts.delete(characterId);
    };
  };

  ensureBulk = (): Promise<void> => {
    if (this.bulkFreshDeadlineMono > this.env.monoNow()) return Promise.resolve();
    if (this.bulkRequest) return this.bulkRequest;
    if (this.isReadDisabled()) {
      this.markBulkReadFailed();
      return Promise.resolve();
    }
    this.publishWeeklyRanking({ state: 'loading' });
    const revisions = new Map(ACTIVE_APPLAUSE_CHARACTERS.map((character) => [
      character.characterId,
      this.entry(character.characterId).revision,
    ]));
    const generation = this.networkGeneration;
    const request = this.fetchBulk(revisions, generation).finally(() => {
      if (this.bulkRequest === request) this.bulkRequest = undefined;
    });
    this.bulkRequest = request;
    return request;
  };

  private async fetchBulk(revisions: Map<number, number>, generation: number): Promise<void> {
    try {
      const response = await this.activeFetch('/api/v1/characters/applause');
      if (generation !== this.networkGeneration) return;
      if (response.status === 200) {
        const parsed = parseApplauseBulkResponse(await safeJson(response));
        if (!parsed) {
          this.markBulkReadFailed();
          return;
        }
        const freshness = computeFreshness(parsed.asOf, response.headers.get('Age'), parsed.periods, this.env);
        if (
          !freshness
          || freshness.periodBoundaryDeadlinesMono.week <= this.env.monoNow()
        ) {
          this.markBulkReadFailed();
          return;
        }
        this.bulkFreshDeadlineMono = freshness.periodDeadlinesMono.week;
        const counts = new Map<number, number>();
        for (const character of parsed.characters) {
          counts.set(character.characterId, character.week);
          this.applyGetWeek(
            character.characterId,
            character.week,
            parsed.periods.week,
            freshness,
            revisions.get(character.characterId) ?? 0,
          );
        }
        this.publishWeeklyRanking({
          state: 'ready',
          weekId: parsed.periods.week,
          counts,
          authorityAtMs: freshness.authorityAtMs,
          freshDeadlineMono: freshness.periodDeadlinesMono.week,
          boundaryDeadlineMono: freshness.periodBoundaryDeadlinesMono.week,
        });
        this.scheduleWeekBoundary();
        return;
      }
      if (response.status === 429) {
        this.setReadCooldown(retryAfterSeconds(response, DEFAULT_RATE_COOLDOWN_SECONDS, this.env.wallNow()));
        this.markBulkReadFailed();
        return;
      }
      if (isServiceStatus(response.status)) {
        this.enterServiceCooldown();
        this.markBulkReadFailed();
        return;
      }
      this.markBulkReadFailed();
    } catch {
      if (generation === this.networkGeneration) this.markBulkReadFailed();
    }
  }

  ensureCharacter = async (characterId: number): Promise<void> => {
    const character = getActiveApplauseCharacterById(characterId);
    if (!character) return;
    if (currentButtonWeek(this.entry(characterId), this.env.monoNow())) return;
    if (this.bulkRequest) {
      await this.bulkRequest;
      if (currentButtonWeek(this.entry(characterId), this.env.monoNow())) return;
    }
    await this.fetchSingle(character);
  };

  ensureStats = (characterId: number): Promise<void> => {
    const character = getActiveApplauseCharacterById(characterId);
    if (!character) return Promise.resolve();
    const entry = this.entry(characterId);
    const now = this.env.monoNow();
    const hasFreshStats = Boolean(
      entry.statsTotal
      && entry.statsTotal.deadlineMono > now
      && APPLAUSE_PERIOD_KEYS.every((period) => (entry.periods[period]?.deadlineMono ?? 0) > now),
    );
    return hasFreshStats ? Promise.resolve() : this.fetchSingle(character);
  };

  private fetchSingle(character: ApplauseCharacterIdentity): Promise<void> {
    const existing = this.singleRequests.get(character.characterId);
    if (existing) return existing;
    const entry = this.entry(character.characterId);
    if (this.isReadDisabled()) {
      entry.readState = 'failed';
      this.notifyCharacter(character.characterId);
      return Promise.resolve();
    }
    const revision = entry.revision;
    const generation = this.networkGeneration;
    entry.readState = 'loading';
    this.notifyCharacter(character.characterId);
    const request = this.fetchSingleNetwork(character, revision, generation).finally(() => {
      if (this.singleRequests.get(character.characterId) === request) {
        this.singleRequests.delete(character.characterId);
      }
    });
    this.singleRequests.set(character.characterId, request);
    return request;
  }

  private async fetchSingleNetwork(
    character: ApplauseCharacterIdentity,
    revision: number,
    generation: number,
  ): Promise<void> {
    const entry = this.entry(character.characterId);
    try {
      const response = await this.activeFetch(
        `/api/v1/characters/${encodeURIComponent(character.name)}/applause`,
      );
      if (generation !== this.networkGeneration) return;
      if (response.status === 200) {
        const parsed = parseApplauseCharacterResponse(await safeJson(response), character);
        if (!parsed) {
          entry.readState = 'failed';
          this.notifyCharacter(character.characterId);
          return;
        }
        const freshness = computeFreshness(parsed.asOf, response.headers.get('Age'), parsed.periods, this.env);
        if (!freshness) {
          entry.readState = 'failed';
          this.notifyCharacter(character.characterId);
          return;
        }
        this.applySingleGet(character, parsed, freshness, revision);
        return;
      }
      if (response.status === 429) {
        this.setReadCooldown(retryAfterSeconds(response, DEFAULT_RATE_COOLDOWN_SECONDS, this.env.wallNow()));
      } else if (isServiceStatus(response.status)) {
        this.enterServiceCooldown();
      }
      entry.readState = 'failed';
      this.notifyCharacter(character.characterId);
    } catch {
      if (generation !== this.networkGeneration) return;
      entry.readState = 'failed';
      this.notifyCharacter(character.characterId);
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
    if (this.inFlightBatch || this.isHidden() || this.isWriteDisabled() || this.pendingEntries().length === 0) return;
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
    if (this.inFlightBatch || this.isWriteDisabled()) return;
    if (!keepalive && this.isHidden()) return;
    this.clearSchedulerTimers();
    const batch = this.sealBatch();
    if (!batch) return;
    this.inFlightBatch = batch;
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
    const freshness = computeFreshness(response.appliedAt, null, response.periods, this.env);
    if (!freshness) {
      this.removeInFlight(batch);
      this.emitNotice('点赞失败');
      return;
    }
    for (const applied of response.applied) {
      const entry = this.entry(applied.characterId);
      entry.inFlight = Math.max(0, entry.inFlight - applied.delta);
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
      if (batch.generation !== this.networkGeneration) return;
      if (response.status === 200) {
        const parsed = parseApplausePostResponse(await safeJson(response), batch.increments);
        if (parsed) this.applyPostSuccess(batch, parsed);
        else {
          this.removeInFlight(batch);
          this.emitNotice('点赞失败');
        }
      } else if (response.status === 429) {
        this.clearAllOptimistic(false);
        this.setWriteCooldown(retryAfterSeconds(response, DEFAULT_RATE_COOLDOWN_SECONDS, this.env.wallNow()));
        this.emitNotice('点赞太快了，请稍后再试');
      } else if (isServiceStatus(response.status)) {
        this.enterServiceCooldown();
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
      if (this.inFlightBatch === batch) this.inFlightBatch = undefined;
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
      if (!this.inFlightBatch) void this.drain(true);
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
