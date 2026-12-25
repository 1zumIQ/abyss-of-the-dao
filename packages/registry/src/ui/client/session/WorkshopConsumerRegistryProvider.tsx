'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  Fragment,
  type ReactNode,
} from 'react';
import * as Effect from 'effect/Effect';

import {
  type WorkshopConsumerRegistryClient,
  type WorkshopConsumerRegistrySessionPort,
  type WorkshopConsumerRegistrySessionSnapshot,
  type WorkshopConsumerReleaseContentClient,
} from '@daoyuan/registry/client';
import {
  createBrowserWorkshopConsumerRegistrySession,
  INITIAL_CONSUMER_REGISTRY_SNAPSHOT,
} from '@daoyuan/registry/client/consumer-session';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { useToast } from '@daoyuan/ui/toast';
import { createLifetime, type TimerSlot } from '@daoyuan/effect-kit/lifetime';
import { useEffectRunner } from '@daoyuan/effect-kit/react';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { EffectRunner } from '@daoyuan/effect-kit/run';
import {
  useWorkshopBrowserAuth,
} from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from './WorkshopConsumerRegistryContext';

type DeferredWorkshopConsumerRegistrySessionSnapshot =
  WorkshopConsumerRegistrySessionSnapshot & Readonly<{
    sessionRevision: number;
  }>;

const INITIAL_SESSION_SNAPSHOT = Object.freeze({
  ...INITIAL_CONSUMER_REGISTRY_SNAPSHOT,
  sessionRevision: 0,
}) satisfies DeferredWorkshopConsumerRegistrySessionSnapshot;

type WorkshopConsumerRegistrySessionFactory =
  () => WorkshopConsumerRegistrySessionPort;

/**
 * How long the browser Registry session outlives its last boundary, so moving
 * between the consumer and private route groups does not reload the snapshot.
 */
const WORKSHOP_CONSUMER_REGISTRY_RETENTION_MILLISECONDS = 30_000;

class DeferredWorkshopConsumerRegistrySession
implements WorkshopConsumerRegistrySessionPort {
  readonly #createSession: WorkshopConsumerRegistrySessionFactory;
  readonly #listeners = new Set<() => void>();
  #session: WorkshopConsumerRegistrySessionPort | null = null;
  #unsubscribe: (() => void) | null = null;
  #disconnect: (() => void) | null = null;
  readonly #retainMilliseconds: number;
  /** The grace period after the last lease; the session outlives every boundary, so its lifetime never closes. */
  readonly #release: TimerSlot;
  #connectionLeases = 0;
  #connectionGeneration = 0;
  #sessionRevision = 0;
  #hasCreatedSession = false;
  #snapshot: DeferredWorkshopConsumerRegistrySessionSnapshot = (
    INITIAL_SESSION_SNAPSHOT
  );
  /** The session's own snapshot behind `#snapshot`; a session replaces it only when it changes. */
  #published: WorkshopConsumerRegistrySessionSnapshot = INITIAL_CONSUMER_REGISTRY_SNAPSHOT;
  #consumerRegistry = this.#createConsumerRegistryClient();
  #releaseContent = this.#createReleaseContentClient();

  get consumerRegistry(): WorkshopConsumerRegistryClient {
    return this.#consumerRegistry;
  }

  get releaseContent(): WorkshopConsumerReleaseContentClient {
    return this.#releaseContent;
  }

  constructor(
    createSession: WorkshopConsumerRegistrySessionFactory,
    retainMilliseconds: number,
    /** The clock its grace period runs on; only a boundary on the same runner may adopt it. */
    readonly runner: EffectRunner,
  ) {
    this.#createSession = createSession;
    this.#retainMilliseconds = retainMilliseconds;
    this.#release = createLifetime(runner).slot();
  }

  /** Whether an unleased session is still connected inside its grace period. */
  get connected(): boolean {
    return this.#disconnect !== null;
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
    this.#release.clear();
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
      const release = () => {
        if (
          this.#connectionLeases !== 0
          || this.#connectionGeneration !== cleanupGeneration
        ) return;
        this.#releaseNow();
      };
      if (this.#retainMilliseconds > 0) {
        this.#release.arm(this.#retainMilliseconds, release);
      } else {
        globalThis.queueMicrotask(release);
      }
    };
  }

  /** Ends an unleased grace period at once, e.g. for a different identity. */
  releaseIfUnleased(): void {
    if (this.#connectionLeases === 0) this.#releaseNow();
  }

  #releaseNow(): void {
    this.#release.clear();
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
  }

  readonly retry = (): Promise<boolean> => this.#ensureSession().retry();

  readonly copyPinnedBytesForPreview = () => (
    this.#readLeased((session) => session.copyPinnedBytesForPreview())
  );

  readonly cardManifest = (coreVersion: string) => (
    this.#readLeased((session) => session.cardManifest(coreVersion))
  );

  /** Keeps the session connected for one read, even when no boundary holds it. */
  #readLeased<A>(read: (session: WorkshopConsumerRegistrySessionPort) => Promise<A>): Promise<A> {
    const release = this.connect();
    return runPromise(Effect.tryPromise({
      try: () => read(this.#ensureSession()),
      catch: (error) => error,
    }).pipe(Effect.ensuring(Effect.sync(release))));
  }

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
      collection: (scope) => this.#ensureSession().consumerRegistry.collection(scope),
      packageCover: (packageId) => this.#ensureSession().consumerRegistry.packageCover(packageId),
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
      this.#published === snapshot
      && this.#snapshot.sessionRevision === this.#sessionRevision
    ) return;
    this.#published = snapshot;
    this.#snapshot = Object.freeze({
      ...snapshot,
      sessionRevision: this.#sessionRevision,
    });
    for (const listener of this.#listeners) listener();
  }
}

type RetainedWorkshopConsumerRegistrySession = {
  readonly session: DeferredWorkshopConsumerRegistrySession;
  scopeKey: string | null;
};

// One retained session per factory; only a boundary for the same identity
// scope and the same runner may adopt it, and any other acquisition ends its
// grace period at once.
const retainedSessions = new WeakMap<
  WorkshopConsumerRegistrySessionFactory,
  RetainedWorkshopConsumerRegistrySession
>();

export function WorkshopConsumerRegistrySessionBoundary({
  children,
  createSession,
  retainMilliseconds = 0,
  autoConnect = true,
  scopeKey = null,
}: Readonly<{
  children: ReactNode;
  createSession: WorkshopConsumerRegistrySessionFactory;
  /** Keeps the session connected this long after its last boundary unmounts. */
  retainMilliseconds?: number;
  /** Loads the Registry when the boundary mounts. Action-only boundaries connect on demand. */
  autoConnect?: boolean;
  /** Identity the session is scoped to; a retained session never crosses it. */
  scopeKey?: string | null;
}>) {
  const t = useTranslations(registryMessages);
  const { showToast, closeToast } = useToast();
  const runner = useEffectRunner();
  const [session] = useState(() => {
    const retained = retainMilliseconds > 0
      ? retainedSessions.get(createSession)
      : undefined;
    return retained?.scopeKey === scopeKey && retained.session.connected && retained.session.runner === runner
      ? retained.session
      : new DeferredWorkshopConsumerRegistrySession(
        createSession,
        retainMilliseconds,
        runner,
      );
  });
  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getServerSnapshot,
  );

  const scopeKeyRef = useRef(scopeKey);
  useEffect(() => {
    scopeKeyRef.current = scopeKey;
  }, [scopeKey]);
  useEffect(() => {
    if (!autoConnect) return;
    if (retainMilliseconds <= 0) return session.connect();
    const previous = retainedSessions.get(createSession);
    if (previous && previous.session !== session) {
      previous.session.releaseIfUnleased();
    }
    const entry: RetainedWorkshopConsumerRegistrySession = {
      session,
      scopeKey: scopeKeyRef.current,
    };
    retainedSessions.set(createSession, entry);
    const release = session.connect();
    return () => {
      // The identity at release, not at mount, decides who may adopt it.
      entry.scopeKey = scopeKeyRef.current;
      release();
    };
  }, [autoConnect, createSession, retainMilliseconds, session]);

  const stale = snapshot.registrySnapshotSource === 'last-known-good';
  const refreshFailure = snapshot.refreshFailure ?? null;
  const [staleDismissed, setStaleDismissed] = useState(false);
  if (!stale && staleDismissed) setStaleDismissed(false);
  useEffect(() => {
    if (stale && !staleDismissed) {
      showToast({
        id: 'workshop-registry-stale',
        message: t("using_the_last_successfully_loaded_content"),
        description: t("directory_updates_cannot_be_checked_right_now_the_last_successfully_lo"),
        actions: refreshFailure === null ? undefined : <FailureDetails {...refreshFailure} compact />,
        tone: 'warning',
        persistent: true,
        onDismiss: () => setStaleDismissed(true),
      });
    } else {
      closeToast('workshop-registry-stale');
    }
  }, [stale, staleDismissed, refreshFailure, t, showToast, closeToast]);
  useEffect(() => () => closeToast('workshop-registry-stale'), [closeToast]);

  const value = useMemo<WorkshopConsumerRegistryContextValue>(
    () => {
      const { sessionRevision: _revision, ...published } = snapshot;
      return Object.freeze({
        ...published,
        consumerRegistry: session.consumerRegistry,
        releaseContent: session.releaseContent,
        retry: session.retry,
        copyPinnedBytesForPreview: session.copyPinnedBytesForPreview,
        cardManifest: session.cardManifest,
      });
    },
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
  autoConnect = true,
}: Readonly<{ children: ReactNode; autoConnect?: boolean }>) {
  const { snapshot } = useWorkshopBrowserAuth();
  return (
    <WorkshopConsumerRegistrySessionBoundary
      createSession={createBrowserWorkshopConsumerRegistrySession}
      retainMilliseconds={WORKSHOP_CONSUMER_REGISTRY_RETENTION_MILLISECONDS}
      autoConnect={autoConnect}
      scopeKey={snapshot.session?.sessionKey ?? null}
    >
      {children}
    </WorkshopConsumerRegistrySessionBoundary>
  );
}
