'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import type {
  ActivateApplauseStore,
  ApplauseCharacterSnapshot,
  ApplauseGlobalSnapshot,
  ApplauseRankingSnapshot,
  ApplauseStorePort,
  ApplauseWeeklyRankingSnapshot,
} from '../applause/client-store-contract';
import type { ApplauseQuotaSnapshot } from '../applause/quota';
import { InertApplauseStore } from '../applause/inert-client-store';
import {
  APPLAUSE_FEEDBACK_ANNOUNCE_EVENT,
  type ApplauseFeedbackAnnouncementDetail,
} from '../applause/feedback-events';

const isolatedApplauseStore = new InertApplauseStore();
const ApplauseContext = createContext<ApplauseStorePort>(isolatedApplauseStore);
const ApplauseActivationContext = createContext<ActivateApplauseStore>(
  () => isolatedApplauseStore,
);
// Isolated component tests and static render helpers do not mount the root layout.
// The fallback is intentionally inert; real pages install the core through a consumer boundary.

export function ApplauseProvider({
  children,
  store: providedStore,
  enableLifecycle = true,
}: {
  children: ReactNode;
  store?: ApplauseStorePort;
  enableLifecycle?: boolean;
}) {
  const [store, setStore] = useState<ApplauseStorePort>(
    () => providedStore ?? new InertApplauseStore(),
  );
  const activeStoreRef = useRef<ApplauseStorePort | undefined>(providedStore);
  const activate = useCallback<ActivateApplauseStore>((factory) => {
    if (activeStoreRef.current) return activeStoreRef.current;
    const activeStore = factory();
    activeStoreRef.current = activeStore;
    setStore(activeStore);
    return activeStore;
  }, []);

  useEffect(() => (
    enableLifecycle ? store.startLifecycle() : undefined
  ), [enableLifecycle, store]);

  return (
    <ApplauseActivationContext.Provider value={activate}>
      <ApplauseContext.Provider value={store}>
        {children}
        <ApplauseFeedbackLiveRegion />
        <ApplauseNoticeViewport />
      </ApplauseContext.Provider>
    </ApplauseActivationContext.Provider>
  );
}

export function useActivateApplauseStore(): ActivateApplauseStore {
  return useContext(ApplauseActivationContext);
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

export function useApplauseStore(): ApplauseStorePort {
  return useContext(ApplauseContext);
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

export function useApplauseQuota(): ApplauseQuotaSnapshot {
  const store = useApplauseStore();
  return useSyncExternalStore(
    store.subscribeQuota,
    store.getQuotaSnapshot,
    store.getQuotaSnapshot,
  );
}

/**
 * Passive weekly snapshot for badges/UI. Does not register fetch ownership.
 * Prefer this on virtualized leaves (cards, stats triggers). Pair with a shell
 * owner — gallery root via `useApplauseWeeklyConsumer`, detail/modal via
 * `useApplauseCharacter` + `useApplauseCharacterConsumer`.
 */
export function useApplauseWeeklyRanking(): ApplauseWeeklyRankingSnapshot {
  const store = useApplauseStore();
  return useSyncExternalStore(
    store.subscribeWeeklyRanking,
    store.getWeeklyRankingSnapshot,
    store.getWeeklyRankingSnapshot,
  );
}

/**
 * Active weekly consumer for shells that own fetch lifecycle (e.g. gallery root).
 * Composes the passive snapshot hook so shells get data + ownership in one call;
 * the extra `useApplauseStore()` from composition is intentional and cheap.
 * Character detail/modal shells instead pair `useApplauseCharacter` with
 * side-effect-only `useApplauseCharacterConsumer` (no combined return).
 */
export function useApplauseWeeklyConsumer(): ApplauseWeeklyRankingSnapshot {
  const snapshot = useApplauseWeeklyRanking();
  const store = useApplauseStore();
  useEffect(() => {
    return store.registerWeeklyConsumer();
  }, [store]);
  return snapshot;
}

export function useApplauseRanking(): ApplauseRankingSnapshot {
  const store = useApplauseStore();
  return useSyncExternalStore(
    store.subscribeRanking,
    store.getRankingSnapshot,
    store.getRankingSnapshot,
  );
}

/**
 * Keeps a visible full-statistics surface inside the applause propagation
 * budget. Unlike the weekly shell owner, this is only installed while a
 * statistics Popover is actually open.
 */
export function useApplauseRankingConsumer(enabled: boolean): void {
  const store = useApplauseStore();
  useEffect(() => {
    if (!enabled) return undefined;
    return store.registerRankingConsumer();
  }, [enabled, store]);
}

/**
 * Registers character-scoped fetch ownership (currently weekly ranking).
 * Side-effect only — read snapshots via `useApplauseCharacter` /
 * `useApplauseWeeklyRanking`. Differs from `useApplauseWeeklyConsumer`, which
 * returns the weekly snapshot for gallery shells that need both in one hook.
 */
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
