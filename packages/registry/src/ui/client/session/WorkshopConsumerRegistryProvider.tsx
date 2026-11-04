'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  Fragment,
  type ReactNode,
} from 'react';

import {
  type WorkshopConsumerRegistryClient,
  type WorkshopConsumerRegistryPinnedBytesV1,
  type WorkshopConsumerRegistrySessionPort,
  type WorkshopConsumerRegistrySessionSnapshot,
  type WorkshopConsumerReleaseContentClient,
} from '@daoyuan/registry/client';
import {
  createBrowserWorkshopConsumerRegistrySession,
} from '@daoyuan/registry/client/consumer-session';
import { useToast } from '@daoyuan/ui/toast';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from './WorkshopConsumerRegistryContext';

type DeferredWorkshopConsumerRegistrySessionSnapshot =
  WorkshopConsumerRegistrySessionSnapshot & Readonly<{
    sessionRevision: number;
  }>;

const INITIAL_SESSION_SNAPSHOT = Object.freeze({
  status: 'loading',
  failureReason: null,
  failureId: null,
  registrySnapshotSource: null,
  readOnly: true,
  sessionRevision: 0,
}) satisfies DeferredWorkshopConsumerRegistrySessionSnapshot;

type WorkshopConsumerRegistrySessionFactory =
  () => WorkshopConsumerRegistrySessionPort;

class DeferredWorkshopConsumerRegistrySession
implements WorkshopConsumerRegistrySessionPort {
  readonly #createSession: WorkshopConsumerRegistrySessionFactory;
  readonly #listeners = new Set<() => void>();
  #session: WorkshopConsumerRegistrySessionPort | null = null;
  #unsubscribe: (() => void) | null = null;
  #disconnect: (() => void) | null = null;
  #connectionLeases = 0;
  #connectionGeneration = 0;
  #sessionRevision = 0;
  #hasCreatedSession = false;
  #snapshot: DeferredWorkshopConsumerRegistrySessionSnapshot = (
    INITIAL_SESSION_SNAPSHOT
  );
  #consumerRegistry = this.#createConsumerRegistryClient();
  #releaseContent = this.#createReleaseContentClient();

  get consumerRegistry(): WorkshopConsumerRegistryClient {
    return this.#consumerRegistry;
  }

  get releaseContent(): WorkshopConsumerReleaseContentClient {
    return this.#releaseContent;
  }

  constructor(createSession: WorkshopConsumerRegistrySessionFactory) {
    this.#createSession = createSession;
  }

  readonly getSnapshot = ():
    DeferredWorkshopConsumerRegistrySessionSnapshot => this.#snapshot;

  readonly getServerSnapshot = ():
    DeferredWorkshopConsumerRegistrySessionSnapshot => (
    INITIAL_SESSION_SNAPSHOT
  );

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  connect(): () => void {
    this.#connectionLeases += 1;
    this.#connectionGeneration += 1;
    if (!this.#disconnect) {
      this.#disconnect = this.#ensureSession().connect();
    }
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      this.#connectionLeases -= 1;
      if (this.#connectionLeases !== 0) return;
      const cleanupGeneration = ++this.#connectionGeneration;
      globalThis.queueMicrotask(() => {
        if (
          this.#connectionLeases !== 0
          || this.#connectionGeneration !== cleanupGeneration
        ) return;
        const disconnectedSession = this.#session;
        const disconnect = this.#disconnect;
        const unsubscribe = this.#unsubscribe;
        this.#disconnect = null;
        this.#unsubscribe = null;
        disconnect?.();
        unsubscribe?.();
        if (this.#session === disconnectedSession) {
          this.#session = null;
        }
      });
    };
  }

  readonly retry = (): Promise<boolean> => this.#ensureSession().retry();

  readonly copyPinnedBytesForPreview = ():
    Promise<WorkshopConsumerRegistryPinnedBytesV1> => (
    this.#ensureSession().copyPinnedBytesForPreview()
  );

  #ensureSession(): WorkshopConsumerRegistrySessionPort {
    if (this.#session) return this.#session;
    const session = this.#createSession();
    if (this.#hasCreatedSession) {
      this.#sessionRevision += 1;
      this.#consumerRegistry = this.#createConsumerRegistryClient();
      this.#releaseContent = this.#createReleaseContentClient();
    }
    this.#hasCreatedSession = true;
    this.#session = session;
    this.#unsubscribe = session.subscribe(() => {
      if (this.#session === session) {
        this.#publishSnapshot(session.getSnapshot());
      }
    });
    this.#publishSnapshot(session.getSnapshot());
    return session;
  }

  #createConsumerRegistryClient(): WorkshopConsumerRegistryClient {
    return Object.freeze({
      query: (query) => this.#ensureSession().consumerRegistry.query(query),
    });
  }

  #createReleaseContentClient(): WorkshopConsumerReleaseContentClient {
    return Object.freeze({
      matchesEntries: (packageId, version, text, signal) => this.#ensureSession().releaseContent.matchesEntries(packageId, version, text, signal),
      open: (packageId, version, options) => (
        this.#ensureSession().releaseContent.open(packageId, version, options)
      ),
      query: (packageId, version, view, options) => (
        this.#ensureSession().releaseContent.query(
          packageId,
          version,
          view,
          options,
        )
      ),
    });
  }

  #publishSnapshot(snapshot: WorkshopConsumerRegistrySessionSnapshot): void {
    if (
      this.#snapshot.status === snapshot.status
      && this.#snapshot.failureReason === snapshot.failureReason
      && this.#snapshot.failureId === snapshot.failureId
      && this.#snapshot.registrySnapshotSource
        === snapshot.registrySnapshotSource
      && this.#snapshot.readOnly === snapshot.readOnly
      && this.#snapshot.sessionRevision === this.#sessionRevision
    ) return;
    this.#snapshot = Object.freeze({
      ...snapshot,
      sessionRevision: this.#sessionRevision,
    });
    for (const listener of this.#listeners) listener();
  }
}

export function WorkshopConsumerRegistrySessionBoundary({
  children,
  createSession,
}: Readonly<{
  children: ReactNode;
  createSession: WorkshopConsumerRegistrySessionFactory;
}>) {
  const t = useTranslations(registryMessages);
  const { showToast, closeToast } = useToast();
  const [session] = useState(
    () => new DeferredWorkshopConsumerRegistrySession(createSession),
  );
  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getServerSnapshot,
  );

  useEffect(() => session.connect(), [session]);

  const stale = snapshot.registrySnapshotSource === 'last-known-good';
  const [staleDismissed, setStaleDismissed] = useState(false);
  if (!stale && staleDismissed) setStaleDismissed(false);
  useEffect(() => {
    if (stale && !staleDismissed) {
      showToast({
        id: 'workshop-registry-stale',
        message: t("using_the_last_successfully_loaded_content"),
        description: t("directory_updates_cannot_be_checked_right_now_the_last_successfully_lo"),
        tone: 'warning',
        persistent: true,
        onDismiss: () => setStaleDismissed(true),
      });
    } else {
      closeToast('workshop-registry-stale');
    }
  }, [stale, staleDismissed, t, showToast, closeToast]);
  useEffect(() => () => closeToast('workshop-registry-stale'), [closeToast]);

  const value = useMemo<WorkshopConsumerRegistryContextValue>(
    () => Object.freeze({
      status: snapshot.status,
      failureReason: snapshot.failureReason,
      failureId: snapshot.failureId,
      registrySnapshotSource: snapshot.registrySnapshotSource,
      readOnly: snapshot.readOnly,
      consumerRegistry: session.consumerRegistry,
      releaseContent: session.releaseContent,
      retry: session.retry,
      copyPinnedBytesForPreview: session.copyPinnedBytesForPreview,
    }),
    [session, snapshot],
  );

  return (
    <WorkshopConsumerRegistryContext.Provider value={value}>
      <Fragment key={snapshot.sessionRevision}>
        {children}
      </Fragment>
    </WorkshopConsumerRegistryContext.Provider>
  );
}

export function WorkshopConsumerRegistryProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <WorkshopConsumerRegistrySessionBoundary
      createSession={createBrowserWorkshopConsumerRegistrySession}
    >
      {children}
    </WorkshopConsumerRegistrySessionBoundary>
  );
}
