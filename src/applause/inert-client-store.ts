import type {
  ApplauseCharacterSnapshot,
  ApplauseGlobalSnapshot,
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
const IDLE_WEEKLY_SNAPSHOT: ApplauseWeeklyRankingSnapshot = Object.freeze({ state: 'idle' });
const RESOLVED = Promise.resolve();

export class InertApplauseStore implements ApplauseStorePort {
  private readonly characterSnapshots = new Map<number, ApplauseCharacterSnapshot>();

  getMonoNow = (): number => (
    typeof performance === 'undefined' ? Date.now() : performance.now()
  );

  subscribeCharacter = (): (() => void) => NOOP;

  subscribeGlobal = (): (() => void) => NOOP;

  subscribeWeeklyRanking = (): (() => void) => NOOP;

  getWeeklyRankingSnapshot = (): ApplauseWeeklyRankingSnapshot => IDLE_WEEKLY_SNAPSHOT;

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

  registerBulkConsumer = (): (() => void) => NOOP;

  registerCharacterConsumer = (): (() => void) => NOOP;

  ensureBulk = (): Promise<void> => RESOLVED;

  ensureCharacter = (): Promise<void> => RESOLVED;

  ensureStats = (): Promise<void> => RESOLVED;

  applaud = (): boolean => false;

  startLifecycle = (): (() => void) => NOOP;
}
