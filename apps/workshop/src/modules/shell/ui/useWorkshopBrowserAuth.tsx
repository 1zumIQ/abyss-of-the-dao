'use client';

import {
  createBrowserAuthFacade,
  type BrowserAuthFacade,
  type BrowserAuthSnapshot,
} from '@daoyuan/auth/browser';
import {
  normalizeAuthReturnTo,
  type ConsumerPolicyId,
} from '@daoyuan/auth/contracts';
import {
  useCallback,
  createContext,
  useEffect,
  useContext,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import { resolveWorkshopEmbedMode } from './useWorkshopEmbedMode';

export function normalizeWorkshopReturnTo(value: string): string {
  const normalized = normalizeAuthReturnTo(value);
  if (!normalized) return '/workshop';
  const pathname = new URL(normalized, 'https://workshop.daoyuan.invalid').pathname;
  return pathname === '/workshop' || pathname.startsWith('/workshop/')
    ? normalized
    : '/workshop';
}

export type WorkshopAuthDialogState =
  | Readonly<{
      kind: 'settings';
      returnTo: string;
      focusReturnTarget?: HTMLElement;
    }>
  | Readonly<{
      kind: 'consumer';
      consumerPolicyId: ConsumerPolicyId;
      returnTo: string;
      initialError?: string;
    }>;

export type WorkshopBrowserAuthContextValue = Readonly<{
  facade: BrowserAuthFacade;
  snapshot: BrowserAuthSnapshot;
  dialog: WorkshopAuthDialogState | null;
  openSettings(returnTo: string, focusReturnTarget?: HTMLElement): void;
  closeDialog(): void;
  completeConsumerAuthorization(): void;
  requestConsumerAuthorization(
    consumerPolicyId: ConsumerPolicyId,
  ): Promise<boolean>;
}>;

const WorkshopBrowserAuthContext = createContext<
  WorkshopBrowserAuthContextValue | null
>(null);

function createWorkshopBrowserAuthFacade(): BrowserAuthFacade {
  return createBrowserAuthFacade({
    surface: 'workshop-top-level',
    adoptGrantedStorageAccessOnStart: false,
    sessionFallbackPath: '/workshop/api/auth/session',
  });
}

type PendingConsumerAuthorization = Readonly<{
  consumerPolicyId: ConsumerPolicyId;
  resolve(authorized: boolean): void;
}>;

export function WorkshopBrowserAuthProvider({
  children,
  createFacade = createWorkshopBrowserAuthFacade,
}: Readonly<{
  children: ReactNode;
  createFacade?: () => BrowserAuthFacade;
}>) {
  const [facade] = useState<BrowserAuthFacade>(createFacade);
  const [dialog, setDialog] = useState<WorkshopAuthDialogState | null>(null);
  const pendingConsumer = useRef<PendingConsumerAuthorization | null>(null);
  const activeConsumerRequest = useRef<Readonly<{
    consumerPolicyId: ConsumerPolicyId;
    promise: Promise<boolean>;
    token: symbol;
  }> | null>(null);
  const subscribe = useCallback(
    (listener: () => void) => facade.subscribe(listener),
    [facade],
  );
  const getSnapshot = useCallback(() => facade.getSnapshot(), [facade]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  useEffect(() => {
    facade.setSurface(
      resolveWorkshopEmbedMode(window) === 'independent'
        ? 'workshop-top-level'
        : 'workshop-tavern-iframe',
    );
    facade.start();
    void facade.loadSession();
    return () => {
      pendingConsumer.current?.resolve(false);
      pendingConsumer.current = null;
      activeConsumerRequest.current = null;
      facade.stop();
    };
  }, [facade]);

  const finishPendingConsumer = useCallback((authorized: boolean) => {
    const pending = pendingConsumer.current;
    pendingConsumer.current = null;
    setDialog(null);
    pending?.resolve(authorized);
  }, []);

  const openSettings = useCallback((
    returnTo: string,
    focusReturnTarget?: HTMLElement,
  ) => {
    facade.cancelLogin();
    finishPendingConsumer(false);
    setDialog({
      kind: 'settings',
      returnTo: normalizeWorkshopReturnTo(returnTo),
      ...(focusReturnTarget?.isConnected ? { focusReturnTarget } : {}),
    });
  }, [facade, finishPendingConsumer]);

  const closeDialog = useCallback(() => {
    facade.cancelLogin();
    finishPendingConsumer(false);
  }, [facade, finishPendingConsumer]);

  const completeConsumerAuthorization = useCallback(() => {
    finishPendingConsumer(true);
  }, [finishPendingConsumer]);

  const requestConsumerAuthorization = useCallback((
    consumerPolicyId: ConsumerPolicyId,
  ): Promise<boolean> => {
    const active = activeConsumerRequest.current;
    if (active) {
      return active.consumerPolicyId === consumerPolicyId
        ? active.promise
        : Promise.resolve(false);
    }

    const token = Symbol('workshop-consumer-authorization');
    const operation = (async () => {
      const outcome = await facade.requireConsumer(consumerPolicyId);
      if (outcome.kind === 'authorized') return true;
      if (outcome.kind === 'superseded') return false;
      const returnTo = normalizeWorkshopReturnTo(
        `${window.location.pathname}${window.location.search}${window.location.hash}`,
      );
      return new Promise<boolean>((resolve) => {
        pendingConsumer.current = { consumerPolicyId, resolve };
        setDialog({
          kind: 'consumer',
          consumerPolicyId,
          returnTo,
          ...(outcome.kind === 'failure'
            ? { initialError: outcome.presentation.message }
            : {}),
        });
      });
    })().finally(() => {
      if (activeConsumerRequest.current?.token === token) {
        activeConsumerRequest.current = null;
      }
    });
    activeConsumerRequest.current = {
      consumerPolicyId,
      promise: operation,
      token,
    };
    return operation;
  }, [facade]);

  const value = useMemo<WorkshopBrowserAuthContextValue>(() => ({
    closeDialog,
    completeConsumerAuthorization,
    dialog,
    facade,
    openSettings,
    requestConsumerAuthorization,
    snapshot,
  }), [
    closeDialog,
    completeConsumerAuthorization,
    dialog,
    facade,
    openSettings,
    requestConsumerAuthorization,
    snapshot,
  ]);

  return (
    <WorkshopBrowserAuthContext.Provider value={value}>
      {children}
    </WorkshopBrowserAuthContext.Provider>
  );
}

export function useWorkshopBrowserAuth(): WorkshopBrowserAuthContextValue {
  const value = useContext(WorkshopBrowserAuthContext);
  if (!value) {
    throw new Error(
      'useWorkshopBrowserAuth must be used within WorkshopBrowserAuthProvider',
    );
  }
  return value;
}
