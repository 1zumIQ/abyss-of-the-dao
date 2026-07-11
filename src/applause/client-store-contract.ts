import type { ApplauseCounts, ApplausePeriodKey, ApplausePeriods } from './contracts';
import type { ApplauseRankedCount, ApplauseRankings } from './ranking';

export type ApplauseReadState = 'idle' | 'loading' | 'ready' | 'failed';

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
  freshDeadlineMono?: number;
  periodBoundaryDeadlinesMono?: Readonly<Record<ApplausePeriodKey, number>>;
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

type Timer = ReturnType<typeof globalThis.setTimeout>;

export type ApplauseClientEnvironment = {
  fetch: typeof globalThis.fetch;
  wallNow: () => number;
  monoNow: () => number;
  setTimeout: (callback: () => void, delayMs: number) => Timer;
  clearTimeout: (timer: Timer) => void;
};

export interface ApplauseStorePort {
  getMonoNow(): number;
  subscribeCharacter(characterId: number, listener: () => void): () => void;
  subscribeGlobal(listener: () => void): () => void;
  subscribeWeeklyRanking(listener: () => void): () => void;
  subscribeRanking(listener: () => void): () => void;
  getWeeklyRankingSnapshot(): ApplauseWeeklyRankingSnapshot;
  getRankingSnapshot(): ApplauseRankingSnapshot;
  getCharacterSnapshot(characterId: number): ApplauseCharacterSnapshot;
  getGlobalSnapshot(): ApplauseGlobalSnapshot;
  registerWeeklyConsumer(): () => void;
  registerCharacterConsumer(characterId: number): () => void;
  ensureWeeklyRanking(): Promise<void>;
  ensureRankings(): Promise<void>;
  applaud(characterId: number): boolean;
  startLifecycle(): () => void;
}

export type ActivateApplauseStore = (factory: () => ApplauseStorePort) => ApplauseStorePort;
