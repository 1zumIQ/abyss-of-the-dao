'use client';

import type { EffectRunner } from '@daoyuan/effect-kit/run';
import type {
  ApplauseCounts,
  ApplausePeriodKey,
  ApplausePeriods,
  ApplauseReadState,
  ApplauseRankedCount,
  ApplauseRankings,
} from '@daoyuan/applause/domain';
import type { ApplauseQuotaSnapshot } from './quota';

export type ApplauseAuthority = {
  value: number;
  authorityAtMs: number;
  deadlineMono: number;
};

export type ApplausePeriodAuthority = ApplauseAuthority & {
  periodId: string;
  boundaryDeadlineMono: number;
};

export type ApplauseCharacterSnapshot = {
  characterId: number;
  confirmedWeek?: number;
  weekId?: string;
  optimisticDelta: number;
  displayWeek?: number;
  readState: ApplauseReadState;
  quotaExhausted: boolean;
  writeDisabled: boolean;
  writeDisabledUntilMono: number;
  statsTotal?: ApplauseAuthority;
  periods: Partial<Record<ApplausePeriodKey, ApplausePeriodAuthority>>;
};

export type ApplauseWeeklyRankingSnapshot = {
  state: ApplauseReadState;
  refreshing: boolean;
  weekId?: string;
  counts?: ReadonlyMap<number, number>;
  rankings?: ReadonlyMap<number, ApplauseRankedCount>;
  authorityAtMs?: number;
  /** Remaining server propagation window at receipt; not a client cache TTL. */
  freshDeadlineMono?: number;
  boundaryDeadlineMono?: number;
};

export type ApplauseRankingSnapshot = {
  state: ApplauseReadState;
  refreshing: boolean;
  periods?: Readonly<ApplausePeriods>;
  counts?: ReadonlyMap<number, ApplauseCounts>;
  rankings?: ApplauseRankings;
  authorityAtMs?: number;
  /** Remaining server propagation window at receipt; not a client cache TTL. */
  freshDeadlineMono?: number;
  periodBoundaryDeadlinesMono?: Readonly<Record<ApplausePeriodKey, number>>;
};

export type ApplauseNotice = {
  id: number;
  message: string;
  messageKey?: 'applauseTooFast' | 'dailyApplauseExhausted' | 'characterDailyApplauseExhausted' | 'weeklyRankingsFailed' | 'rankingsFailed' | 'applauseFailed' | 'applauseUnconfirmed';
};

/** Notice keys that report applause the store did not complete. */
export type ApplauseActionFailureKey =
  | 'applauseFailed'
  | 'applauseUnconfirmed'
  | 'applauseTooFast'
  | 'dailyApplauseExhausted'
  | 'characterDailyApplauseExhausted';

/**
 * One character's applause in one write: `sequence` is the store's
 * `currentWriteSequence()` when that applause was accepted.
 */
export type ApplauseWriteRef = Readonly<{
  characterId: number;
  sequence: number;
}>;

/**
 * One action outcome per occurrence, unlike notices, which repeat at most once
 * per dedupe window. `writes` names the applause it concerns.
 */
export type ApplauseActionFailure = Readonly<{
  messageKey: ApplauseActionFailureKey;
  message: string;
  writes: readonly ApplauseWriteRef[];
}>;

export type ApplauseGlobalSnapshot = {
  writeDisabled: boolean;
  writeDisabledUntilMono: number;
  readDisabled: boolean;
  readDisabledUntilMono: number;
  notice?: ApplauseNotice;
};

export type ApplauseQuotaPrefetchResult =
  | {
      state: 'available';
      remaining: number;
      accountRemaining: number;
      characterRemaining?: number;
    }
  | { state: 'unavailable' };

export type ApplauseLongPressSession = {
  id: number;
  generated: number;
  limit: number;
};

export type ApplauseLongPressUpdate = ApplauseLongPressSession & {
  accepted: number;
};

type Timer = ReturnType<typeof globalThis.setTimeout>;

export type ApplauseSessionStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type ApplauseBroadcastChannel = Pick<
  BroadcastChannel,
  'addEventListener' | 'removeEventListener' | 'postMessage' | 'close'
>;

export type ApplauseClientEnvironment = {
  fetch: typeof globalThis.fetch;
  /** Runs the store's timers and, unless given below, its clocks; tests pass a virtual clock. */
  runner?: EffectRunner;
  /**
   * The wall clock week boundaries and response freshness are judged by; it
   * can move apart from the timers, as on a skewed machine. Defaults to the
   * runner's Clock.
   */
  wallNow?: () => number;
  /** @deprecated Pass a `runner` instead. Still used as the monotonic clock when given. */
  monoNow?: () => number;
  /**
   * @deprecated Pass a `runner` instead. Given together with `clearTimeout`
   * and no `runner`, these timers still run the store's timers and request
   * deadlines, measured on `monoNow`.
   */
  setTimeout?: (callback: () => void, delayMs: number) => Timer;
  /** @deprecated See `setTimeout`. */
  clearTimeout?: (timer: Timer) => void;
  sessionStorage?: ApplauseSessionStorage;
  createBroadcastChannel?: (name: string) => ApplauseBroadcastChannel;
};

export type ApplauseAuthorizationBinding = Readonly<{
  authorizationId: string;
  fetch(input: string, init?: RequestInit): Promise<Response>;
  persistence: 'session' | 'memory-only';
}>;

export interface ApplauseStorePort {
  getMonoNow(): number;
  subscribeCharacter(characterId: number, listener: () => void): () => void;
  subscribeGlobal(listener: () => void): () => void;
  subscribeWeeklyRanking(listener: () => void): () => void;
  subscribeRanking(listener: () => void): () => void;
  subscribeQuota(listener: () => void): () => void;
  subscribeActionFailures(listener: (failure: ApplauseActionFailure) => void): () => void;
  /**
   * The write that applause accepted now will join. Work left over from a
   * partly sent batch joins a later write.
   */
  currentWriteSequence(): number;
  getWeeklyRankingSnapshot(): ApplauseWeeklyRankingSnapshot;
  getRankingSnapshot(): ApplauseRankingSnapshot;
  getCharacterSnapshot(characterId: number): ApplauseCharacterSnapshot;
  getGlobalSnapshot(): ApplauseGlobalSnapshot;
  getQuotaSnapshot(characterId?: number): ApplauseQuotaSnapshot;
  registerWeeklyConsumer(): () => void;
  registerRankingConsumer(): () => void;
  registerCharacterConsumer(characterId: number): () => void;
  ensureWeeklyRanking(): Promise<void>;
  refreshWeeklyRanking(): Promise<void>;
  ensureRankings(): Promise<void>;
  ensureQuota(): Promise<void>;
  bindAuthorization(binding?: ApplauseAuthorizationBinding): void;
  bindAuthSession(sessionKey?: string): void;
  prefetchQuota(characterId?: number): Promise<ApplauseQuotaPrefetchResult>;
  applaud(characterId: number): boolean;
  beginLongPress(characterId: number, quotaPending: boolean): ApplauseLongPressSession | null;
  addLongPress(sessionId: number, count: number): ApplauseLongPressUpdate | null;
  shrinkLongPressLimit(sessionId: number): ApplauseLongPressUpdate | null;
  releaseLongPressQuota(sessionId: number, allowSingleBatchOnly?: boolean): void;
  endLongPress(sessionId: number): void;
  cancelLongPress(sessionId: number): void;
  startLifecycle(): () => void;
}

export type ActivateApplauseStore = (factory: () => ApplauseStorePort) => ApplauseStorePort;
