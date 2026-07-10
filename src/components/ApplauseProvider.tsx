'use client';

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  ApplauseStore,
  type ApplauseCharacterSnapshot,
  type ApplauseGlobalSnapshot,
  type ApplauseWeeklyRankingSnapshot,
} from '../applause/client-store';
import {
  APPLAUSE_FEEDBACK_ANNOUNCE_EVENT,
  type ApplauseFeedbackAnnouncementDetail,
} from '../applause/feedback-events';

const ApplauseContext = createContext<ApplauseStore | null>(null);
// Isolated component tests and static render helpers do not mount the root layout.
// The fallback never starts lifecycle listeners; real pages always receive the root provider store.
const isolatedApplauseStore = new ApplauseStore();
isolatedApplauseStore.ensureBulk = () => Promise.resolve();
isolatedApplauseStore.ensureCharacter = () => Promise.resolve();
isolatedApplauseStore.ensureStats = () => Promise.resolve();

export function ApplauseProvider({
  children,
  store: providedStore,
  enableLifecycle = true,
}: {
  children: ReactNode;
  store?: ApplauseStore;
  enableLifecycle?: boolean;
}) {
  const [ownedStore] = useState(() => new ApplauseStore());
  const store = providedStore ?? ownedStore;

  useEffect(() => (
    enableLifecycle ? store.startLifecycle() : undefined
  ), [enableLifecycle, store]);

  return (
    <ApplauseContext.Provider value={store}>
      {children}
      <ApplauseFeedbackLiveRegion />
      <ApplauseNoticeViewport />
    </ApplauseContext.Provider>
  );
}

function ApplauseFeedbackLiveRegion() {
  const [announcement, setAnnouncement] = useState<ApplauseFeedbackAnnouncementDetail>();

  useEffect(() => {
    const onAnnouncement = (event: Event) => {
      setAnnouncement((event as CustomEvent<ApplauseFeedbackAnnouncementDetail>).detail);
    };
    document.addEventListener(APPLAUSE_FEEDBACK_ANNOUNCE_EVENT, onAnnouncement);
    return () => document.removeEventListener(APPLAUSE_FEEDBACK_ANNOUNCE_EVENT, onAnnouncement);
  }, []);

  return (
    <span
      key={announcement?.id ?? 0}
      className="sr-only"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {announcement?.message ?? ''}
    </span>
  );
}

export function useApplauseStore(): ApplauseStore {
  const store = useContext(ApplauseContext);
  return store ?? isolatedApplauseStore;
}

export function useApplauseCharacter(characterId: number): ApplauseCharacterSnapshot {
  const store = useApplauseStore();
  return useSyncExternalStore(
    (listener) => store.subscribeCharacter(characterId, listener),
    () => store.getCharacterSnapshot(characterId),
    () => store.getCharacterSnapshot(characterId),
  );
}

export function useApplauseGlobal(): ApplauseGlobalSnapshot {
  const store = useApplauseStore();
  return useSyncExternalStore(
    store.subscribeGlobal,
    store.getGlobalSnapshot,
    store.getGlobalSnapshot,
  );
}

export function useApplauseBulkConsumer(): ApplauseWeeklyRankingSnapshot {
  const store = useApplauseStore();
  const snapshot = useSyncExternalStore(
    store.subscribeWeeklyRanking,
    store.getWeeklyRankingSnapshot,
    store.getWeeklyRankingSnapshot,
  );
  useEffect(() => {
    return store.registerBulkConsumer();
  }, [store]);
  return snapshot;
}

export function useApplauseCharacterConsumer(characterId: number): void {
  const store = useApplauseStore();
  useEffect(() => {
    return store.registerCharacterConsumer(characterId);
  }, [characterId, store]);
}

function ApplauseNoticeViewport() {
  const { notice } = useApplauseGlobal();
  return notice ? <TimedApplauseNotice key={notice.id} message={notice.message} /> : null;
}

function TimedApplauseNotice({ message }: { message: string }) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timeout = window.setTimeout(() => setVisible(false), 3000);
    return () => window.clearTimeout(timeout);
  }, []);

  return visible ? <div role="status" className="c-applause-toast">{message}</div> : null;
}
