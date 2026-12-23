'use client';

import { LocalizedMessage, useLocale } from '@daoyuan/i18n/react';
import { applauseNoticeText } from './messages';
export { applauseNoticeText };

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
  ApplauseActionFailure,
  ApplauseCharacterSnapshot,
  ApplauseGlobalSnapshot,
  ApplauseRankingSnapshot,
  ApplauseStorePort,
  ApplauseWeeklyRankingSnapshot,
} from './client-store-contract';
import type { ApplauseQuotaSnapshot } from './quota';
import { InertApplauseStore } from './inert-client-store';
import {
  APPLAUSE_FEEDBACK_ANNOUNCE_EVENT,
  type ApplauseFeedbackAnnouncementDetail,
} from './feedback-events';
import {
  ApplauseActionButtonProvider,
  FallbackApplauseActionButton,
  type ApplauseActionButtonComponent,
} from './ui-dependencies';

const isolatedApplauseStore: ApplauseStorePort = new InertApplauseStore();
const ApplauseContext = createContext({ store: isolatedApplauseStore, ready: false });
const ApplauseActivationContext = createContext<ActivateApplauseStore>(
  () => isolatedApplauseStore,
);
// Isolated component tests and static render helpers do not mount the root layout.
// The fallback is intentionally inert; real pages install the core through a consumer boundary.

export function ApplauseProvider({
  children,
  store: providedStore,
  enableLifecycle = true,
  ActionButton,
  onNotice,
}: {
  children: ReactNode;
  store?: ApplauseStorePort;
  enableLifecycle?: boolean;
  ActionButton?: ApplauseActionButtonComponent;
  onNotice?: (message: ReactNode) => void;
}) {
  const [context, setContext] = useState(() => ({
    store: providedStore ?? new InertApplauseStore(),
    ready: providedStore !== undefined,
  }));
  const { store } = context;
  const activeStoreRef = useRef<ApplauseStorePort | undefined>(providedStore);
  const activate = useCallback<ActivateApplauseStore>((factory) => {
    if (activeStoreRef.current) return activeStoreRef.current;
    const activeStore = factory();
    activeStoreRef.current = activeStore;
    setContext({ store: activeStore, ready: true });
    return activeStore;
  }, []);

  useEffect(() => (
    enableLifecycle ? store.startLifecycle() : undefined
  ), [enableLifecycle, store]);

  return (
    <ApplauseActivationContext.Provider value={activate}>
      <ApplauseContext.Provider value={context}>
        <ApplauseActionButtonProvider value={ActionButton ?? FallbackApplauseActionButton}>
          {children}
          <ApplauseFeedbackLiveRegion />
          <ApplauseNoticeBridge onNotice={onNotice} />
        </ApplauseActionButtonProvider>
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
  return useContext(ApplauseContext).store;
}

export function useApplauseStoreReady(): boolean {
  return useContext(ApplauseContext).ready;
}

export function useApplauseCharacter(characterId: number): ApplauseCharacterSnapshot {
  const store = useApplauseStore();
  return useSyncExternalStore(
    (listener) => store.subscribeCharacter(characterId, listener),
    () => store.getCharacterSnapshot(characterId),
    () => store.getCharacterSnapshot(characterId),
  );
}

function useApplauseGlobal(): ApplauseGlobalSnapshot {
  const store = useApplauseStore();
  return useSyncExternalStore(
    store.subscribeGlobal,
    store.getGlobalSnapshot,
    store.getGlobalSnapshot,
  );
}

export function useApplauseQuota(characterId?: number): ApplauseQuotaSnapshot {
  const store = useApplauseStore();
  return useSyncExternalStore(
    store.subscribeQuota,
    () => store.getQuotaSnapshot(characterId),
    () => store.getQuotaSnapshot(characterId),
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
 * Active weekly surface for shells that need an initial snapshot and own the
 * natural-week boundary refresh (e.g. gallery root). There is no age-based
 * revalidation timer. Composes the passive snapshot hook so shells get data +
 * ownership in one call; the extra store lookup is intentional and cheap.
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
 * Requests the full rankings once whenever a statistics Popover opens. The
 * store deduplicates an already in-flight request; keeping the Popover open
 * does not install a revalidation timer.
 */
export function useApplauseRankingConsumer(enabled: boolean): void {
  const store = useApplauseStore();
  useEffect(() => {
    if (enabled) void store.ensureRankings();
  }, [enabled, store]);
}

/**
 * Registers character-scoped weekly demand when enabled.
 * Side-effect only — read snapshots via `useApplauseCharacter` /
 * `useApplauseWeeklyRanking`. Differs from `useApplauseWeeklyConsumer`, which
 * returns the weekly snapshot for gallery shells that need both in one hook.
 */
export function useApplauseCharacterConsumer(characterId: number, enabled = true): void {
  const store = useApplauseStore();
  useEffect(() => {
    // Registering again for another character retries a failed weekly read.
    return enabled ? store.registerWeeklyConsumer() : undefined;
  }, [characterId, enabled, store]);
}

export function useApplauseFailureText() {
  const { locale } = useLocale();
  return useCallback((failure: ApplauseActionFailure) => applauseNoticeText(failure)[locale], [locale]);
}

function ApplauseNoticeBridge({ onNotice }: { onNotice?: (message: ReactNode) => void }) {
  const { notice } = useApplauseGlobal();
  const lastNoticeIdRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!notice || notice.id === lastNoticeIdRef.current) return;
    lastNoticeIdRef.current = notice.id;
    onNotice?.(<LocalizedMessage message={applauseNoticeText(notice)} />);
  }, [notice, onNotice]);

  return null;
}
