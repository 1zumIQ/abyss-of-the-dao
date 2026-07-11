import type {
  ApplauseCharacterSnapshot,
  ApplauseGlobalSnapshot,
  ApplauseRankingSnapshot,
  ApplauseStorePort,
  ApplauseWeeklyRankingSnapshot,
} from './client-store-contract';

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
const RESOLVED = Promise.resolve();

export class InertApplauseStore implements ApplauseStorePort {
  private readonly characterSnapshots = new Map<number, ApplauseCharacterSnapshot>();

  getMonoNow = (): number => (
    typeof performance === 'undefined' ? Date.now() : performance.now()
  );

  subscribeCharacter = (): (() => void) => NOOP;

  subscribeGlobal = (): (() => void) => NOOP;

  subscribeWeeklyRanking = (): (() => void) => NOOP;

  subscribeRanking = (): (() => void) => NOOP;

  getWeeklyRankingSnapshot = (): ApplauseWeeklyRankingSnapshot => IDLE_WEEKLY_SNAPSHOT;

  getRankingSnapshot = (): ApplauseRankingSnapshot => IDLE_RANKING_SNAPSHOT;

  getCharacterSnapshot = (characterId: number): ApplauseCharacterSnapshot => {
    let snapshot = this.characterSnapshots.get(characterId);
    if (!snapshot) {
      snapshot = Object.freeze({
        characterId,
        optimisticDelta: 0,
        readState: 'idle',
        writeDisabled: false,
        writeDisabledUntilMono: 0,
        periods: Object.freeze({}),
      });
      this.characterSnapshots.set(characterId, snapshot);
    }
    return snapshot;
  };

  getGlobalSnapshot = (): ApplauseGlobalSnapshot => IDLE_GLOBAL_SNAPSHOT;

  registerWeeklyConsumer = (): (() => void) => NOOP;

  registerCharacterConsumer = (): (() => void) => NOOP;

  ensureWeeklyRanking = (): Promise<void> => RESOLVED;

  ensureRankings = (): Promise<void> => RESOLVED;

  applaud = (): boolean => false;

  startLifecycle = (): (() => void) => NOOP;
}
