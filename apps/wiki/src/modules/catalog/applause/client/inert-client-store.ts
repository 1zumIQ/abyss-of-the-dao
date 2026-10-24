'use client';

import type {
  ApplauseCharacterSnapshot,
  ApplauseGlobalSnapshot,
  ApplauseLongPressSession,
  ApplauseLongPressUpdate,
  ApplauseQuotaPrefetchResult,
  ApplauseRankingSnapshot,
  ApplauseStorePort,
  ApplauseWeeklyRankingSnapshot,
} from './client-store-contract';
import {
  APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_DAILY_QUOTA_THRESHOLD,
} from '@daoyuan/catalog/applause/domain/contracts';
import type { ApplauseQuotaSnapshot } from './quota';

const NOOP = () => undefined;
const IDLE_GLOBAL_SNAPSHOT: ApplauseGlobalSnapshot = Object.freeze({
  writeDisabled: false,
  writeDisabledUntilMono: 0,
  readDisabled: false,
  readDisabledUntilMono: 0,
});
const IDLE_WEEKLY_SNAPSHOT: ApplauseWeeklyRankingSnapshot = Object.freeze({
  state: 'idle',
  refreshing: false,
});
const IDLE_RANKING_SNAPSHOT: ApplauseRankingSnapshot = Object.freeze({
  state: 'idle',
  refreshing: false,
});
const IDLE_QUOTA_SNAPSHOT: ApplauseQuotaSnapshot = Object.freeze({
  state: 'unknown',
  limit: APPLAUSE_DAILY_QUOTA_THRESHOLD,
  remaining: APPLAUSE_DAILY_QUOTA_THRESHOLD,
  effectiveRemaining: APPLAUSE_DAILY_QUOTA_THRESHOLD,
  limitingDimension: 'account',
  pending: 0,
  inFlight: 0,
  hasLocalAuthority: false,
});
const RESOLVED = Promise.resolve();
const UNAVAILABLE_QUOTA = Promise.resolve<ApplauseQuotaPrefetchResult>({ state: 'unavailable' });

export class InertApplauseStore implements ApplauseStorePort {
  private readonly characterSnapshots = new Map<number, ApplauseCharacterSnapshot>();
  private readonly quotaSnapshots = new Map<number, ApplauseQuotaSnapshot>();

  getMonoNow = (): number => (
    typeof performance === 'undefined' ? Date.now() : performance.now()
  );

  subscribeCharacter = (): (() => void) => NOOP;

  subscribeGlobal = (): (() => void) => NOOP;

  subscribeWeeklyRanking = (): (() => void) => NOOP;

  subscribeRanking = (): (() => void) => NOOP;

  subscribeQuota = (): (() => void) => NOOP;

  subscribeActionFailures = (): (() => void) => NOOP;

  currentWriteSequence = (): number => 0;

  getWeeklyRankingSnapshot = (): ApplauseWeeklyRankingSnapshot => IDLE_WEEKLY_SNAPSHOT;

  getRankingSnapshot = (): ApplauseRankingSnapshot => IDLE_RANKING_SNAPSHOT;

  getCharacterSnapshot = (characterId: number): ApplauseCharacterSnapshot => {
    let snapshot = this.characterSnapshots.get(characterId);
    if (!snapshot) {
      snapshot = Object.freeze({
        characterId,
        optimisticDelta: 0,
        readState: 'idle',
        quotaExhausted: false,
        writeDisabled: false,
        writeDisabledUntilMono: 0,
        periods: Object.freeze({}),
      });
      this.characterSnapshots.set(characterId, snapshot);
    }
    return snapshot;
  };

  getGlobalSnapshot = (): ApplauseGlobalSnapshot => IDLE_GLOBAL_SNAPSHOT;

  getQuotaSnapshot = (characterId?: number): ApplauseQuotaSnapshot => {
    if (characterId === undefined) return IDLE_QUOTA_SNAPSHOT;
    let snapshot = this.quotaSnapshots.get(characterId);
    if (!snapshot) {
      snapshot = Object.freeze({
        ...IDLE_QUOTA_SNAPSHOT,
        character: Object.freeze({
          characterId,
          state: 'unknown',
          limit: APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
          remaining: APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
          pending: 0,
          inFlight: 0,
          hasLocalAuthority: false,
        }),
        effectiveRemaining: APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
        limitingDimension: 'character',
      });
      this.quotaSnapshots.set(characterId, snapshot);
    }
    return snapshot;
  };

  registerWeeklyConsumer = (): (() => void) => NOOP;

  registerRankingConsumer = (): (() => void) => NOOP;

  registerCharacterConsumer = (): (() => void) => NOOP;

  ensureWeeklyRanking = (): Promise<void> => RESOLVED;

  refreshWeeklyRanking = (): Promise<void> => RESOLVED;

  ensureRankings = (): Promise<void> => RESOLVED;

  ensureQuota = (): Promise<void> => RESOLVED;

  bindAuthorization = (): void => undefined;

  bindAuthSession = (): void => undefined;

  prefetchQuota = (_characterId?: number): Promise<ApplauseQuotaPrefetchResult> => UNAVAILABLE_QUOTA;

  applaud = (): boolean => false;

  beginLongPress = (): ApplauseLongPressSession | null => null;

  addLongPress = (): ApplauseLongPressUpdate | null => null;

  shrinkLongPressLimit = (): ApplauseLongPressUpdate | null => null;

  releaseLongPressQuota = (): void => undefined;

  endLongPress = (): void => undefined;

  cancelLongPress = (): void => undefined;

  startLifecycle = (): (() => void) => NOOP;
}
