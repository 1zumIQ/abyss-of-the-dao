'use client';

import {
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { createRoot } from 'react-dom/client';
import { z } from 'zod';

import {
  DraftEditorProvider,
  useDraftCoordinatorSnapshot,
  useDraftSection,
} from '@/modules/authoring/ui/state/draft-editor-provider';
import {
  DraftRevisionConflictError,
  type DraftSectionAdapter,
  type DraftSectionRead,
  type DraftSectionSaveResult,
} from '@/modules/authoring/ui/state/draft-mutation-coordinator';
import {
  WorkshopHistoryTracker,
} from '@/modules/authoring/ui/state/workshop-history-tracker';

const routePaths = ['/a', '/b', '/c'] as const;
type RoutePath = (typeof routePaths)[number];
type RouteId = 'a' | 'b' | 'c';
type SaveMode = 'normal' | 'hold' | 'conflict';

type BackendRecord = Readonly<{
  revision: number;
  value: string;
}>;

type BackendSnapshot = Readonly<{
  mode: SaveMode;
  pendingSaveCount: number;
  saveAttemptCount: number;
  records: Readonly<Record<RouteId, BackendRecord>>;
}>;

type BackendPersistentState = Pick<BackendSnapshot, 'records' | 'saveAttemptCount'>;

type HeldSave = Readonly<{
  routeId: RouteId;
  value: string;
  expectedRevision: number;
  resolve: (result: DraftSectionSaveResult) => void;
  reject: (error: unknown) => void;
}>;

const BACKEND_SESSION_STORAGE_KEY = 'daoyuan.workshop.navigation-fixture.backend';
const BACKEND_SESSION_STORAGE_SCHEMA_VERSION = 1 as const;
const backendRecordSchema = z.object({
  revision: z.number().int().positive().safe(),
  value: z.string(),
});
const backendPersistentStateSchema = z.object({
  saveAttemptCount: z.number().int().nonnegative().safe(),
  records: z.object({
    a: backendRecordSchema,
    b: backendRecordSchema,
    c: backendRecordSchema,
  }),
});
const backendPersistentEnvelopeSchema = createEnvelopeSchema(
  BACKEND_SESSION_STORAGE_SCHEMA_VERSION,
  backendPersistentStateSchema,
);
const backendPersistentStateCodec = createVersionedEnvelopeCodec({
  schemaVersion: BACKEND_SESSION_STORAGE_SCHEMA_VERSION,
  dataSchema: backendPersistentStateSchema,
  persistedSchema: backendPersistentEnvelopeSchema,
  migrate: (persisted) => persisted.data,
});

const defaultBackendPersistentState: BackendPersistentState = {
  saveAttemptCount: 0,
  records: {
    a: { revision: 1, value: 'server-a' },
    b: { revision: 1, value: 'server-b' },
    c: { revision: 1, value: 'server-c' },
  },
};

function routeId(path: RoutePath): RouteId {
  return path.slice(1) as RouteId;
}

function currentRoute(): RoutePath {
  return routePaths.find((path) => path === window.location.pathname) ?? '/a';
}

function nextLikeHistoryState(path: RoutePath) {
  const segment = routeId(path);
  return {
    __NA: true,
    __PRIVATE_NEXTJS_INTERNALS_TREE: [
      '',
      {
        children: [
          segment,
          { children: ['__PAGE__', {}, null, null, true] },
          null,
          null,
          true,
        ],
      },
      null,
      null,
      true,
    ],
    harnessRoute: path,
  };
}

function readBackendPersistentState(): BackendPersistentState {
  const stored = window.sessionStorage.getItem(BACKEND_SESSION_STORAGE_KEY);
  if (stored === null) return defaultBackendPersistentState;

  const decoded = backendPersistentStateCodec.safeDecodeJson(stored);
  if (decoded.success) return decoded.data.data;

  window.sessionStorage.removeItem(BACKEND_SESSION_STORAGE_KEY);
  return defaultBackendPersistentState;
}

function persistBackendState(snapshot: BackendSnapshot): void {
  window.sessionStorage.setItem(
    BACKEND_SESSION_STORAGE_KEY,
    backendPersistentStateCodec.encodeJson({
      records: snapshot.records,
      saveAttemptCount: snapshot.saveAttemptCount,
    }),
  );
}

function createBackend() {
  const persisted = readBackendPersistentState();
  let snapshot: BackendSnapshot = {
    mode: 'normal',
    pendingSaveCount: 0,
    ...persisted,
  };
  const listeners = new Set<() => void>();
  const heldSaves: HeldSave[] = [];

  const publish = (next: BackendSnapshot) => {
    snapshot = next;
    persistBackendState(snapshot);
    for (const listener of listeners) listener();
  };

  const updateRecord = (
    id: RouteId,
    record: BackendRecord,
    extra: Partial<Omit<BackendSnapshot, 'records'>> = {},
  ) => {
    publish({
      ...snapshot,
      ...extra,
      records: {
        ...snapshot.records,
        [id]: record,
      },
    });
  };

  const commit = (
    id: RouteId,
    value: string,
    expectedRevision: number,
  ): DraftSectionSaveResult => {
    const current = snapshot.records[id];
    if (current.revision !== expectedRevision) {
      throw new DraftRevisionConflictError('409: The server revision has changed');
    }
    const changed = current.value !== value;
    const revision = changed ? current.revision + 1 : current.revision;
    updateRecord(id, { revision, value });
    return { revision, changed };
  };

  const save = async (
    id: RouteId,
    value: string,
    expectedRevision: number,
  ): Promise<DraftSectionSaveResult> => {
    const selectedMode = snapshot.mode;
    publish({
      ...snapshot,
      mode: 'normal',
      saveAttemptCount: snapshot.saveAttemptCount + 1,
    });

    if (selectedMode === 'conflict') {
      const current = snapshot.records[id];
      updateRecord(id, {
        revision: current.revision + 1,
        value: `external-${id}`,
      });
      throw new DraftRevisionConflictError('409: The draft was updated on another page');
    }

    if (selectedMode === 'hold') {
      return new Promise((resolve, reject) => {
        heldSaves.push({
          routeId: id,
          value,
          expectedRevision,
          resolve,
          reject,
        });
        publish({ ...snapshot, pendingSaveCount: heldSaves.length });
      });
    }

    return commit(id, value, expectedRevision);
  };

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    read: (id: RouteId): DraftSectionRead<string> => snapshot.records[id],
    adapter: (id: RouteId): DraftSectionAdapter<string> => ({
      load: async () => snapshot.records[id],
      save: (value, expectedRevision) => save(id, value, expectedRevision),
    }),
    selectMode: (mode: SaveMode) => publish({ ...snapshot, mode }),
    releaseHeldSaves: () => {
      const saves = heldSaves.splice(0);
      publish({ ...snapshot, pendingSaveCount: 0 });
      for (const held of saves) {
        try {
          held.resolve(commit(held.routeId, held.value, held.expectedRevision));
        } catch (error) {
          held.reject(error);
        }
      }
    },
  };
}

const backend = createBackend();

function useBackendSnapshot(): BackendSnapshot {
  return useSyncExternalStore(
    backend.subscribe,
    backend.getSnapshot,
    backend.getSnapshot,
  );
}

function DraftEditor({ path }: Readonly<{ path: RoutePath }>) {
  const id = routeId(path);
  const initial = useMemo(() => backend.read(id), [id]);
  const adapter = useMemo(() => backend.adapter(id), [id]);
  const section = useDraftSection('content', initial, adapter);
  const coordinator = useDraftCoordinatorSnapshot();

  return (
    <section aria-labelledby="editor-heading">
      <h2 id="editor-heading">Draft {id.toUpperCase()}</h2>
      <label htmlFor="draft-input">Local input</label>
      <input
        data-testid="input"
        id="draft-input"
        onChange={(event) => section.update(event.currentTarget.value)}
        value={section.snapshot.value}
      />
      <dl>
        <div>
          <dt>Save state</dt>
          <dd data-testid="save-state">{section.snapshot.state}</dd>
        </div>
        <div>
          <dt>Coordinator revision</dt>
          <dd data-testid="coordinator-revision">{coordinator.revision}</dd>
        </div>
      </dl>
      {section.snapshot.message ? (
        <p data-testid="save-message" role="status">{'messageKey' in section.snapshot.message ? section.snapshot.message.messageKey : 'error'}</p>
      ) : null}
      <div className="actions">
        <button data-testid="flush" onClick={() => void section.flush().catch(() => undefined)}>
          Flush
        </button>
        <button data-testid="mode-hold" onClick={() => backend.selectMode('hold')}>
          Hold next save
        </button>
        <button data-testid="mode-conflict" onClick={() => backend.selectMode('conflict')}>
          Conflict next save
        </button>
        <button data-testid="release-save" onClick={backend.releaseHeldSaves}>
          Release held save
        </button>
      </div>
    </section>
  );
}

function BackendPanel() {
  const snapshot = useBackendSnapshot();
  return (
    <aside aria-labelledby="backend-heading">
      <h2 id="backend-heading">Controlled server</h2>
      <dl>
        {routePaths.map((path) => {
          const id = routeId(path);
          const record = snapshot.records[id];
          return (
            <div key={path}>
              <dt>{id.toUpperCase()}</dt>
              <dd>
                <output data-testid={`server-${id}`}>{record.value}</output>
                {' '}
                <small data-testid={`server-${id}-revision`}>r{record.revision}</small>
              </dd>
            </div>
          );
        })}
      </dl>
      <p>Mode: <output data-testid="backend-mode">{snapshot.mode}</output></p>
      <p>Pending: <output data-testid="pending-save-count">{snapshot.pendingSaveCount}</output></p>
      <p>Attempts: <output data-testid="save-attempt-count">{snapshot.saveAttemptCount}</output></p>
    </aside>
  );
}

function HarnessApp() {
  const [path, setPath] = useState<RoutePath>(currentRoute);

  useEffect(() => {
    const onPopState = () => setPath(currentRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((event: ReactMouseEvent<HTMLAnchorElement>, next: RoutePath) => {
    event.preventDefault();
    if (next === path) return;
    window.history.pushState(nextLikeHistoryState(next), '', next);
    setPath(next);
  }, [path]);

  const initial = backend.read(routeId(path));

  return (
    <>
      <WorkshopHistoryTracker />
      <header>
        <h1>Workshop navigation guard browser fixture</h1>
        <nav aria-label="Fixture routes">
          {routePaths.map((next) => (
            <a
              aria-current={next === path ? 'page' : undefined}
              data-testid={`nav-${routeId(next)}`}
              href={next}
              key={next}
              onClick={(event) => navigate(event, next)}
            >
              {routeId(next).toUpperCase()}
            </a>
          ))}
        </nav>
      </header>
      <main>
        <p>Current route: <strong data-testid="route">{path}</strong></p>
        <DraftEditorProvider draftId={`draft-${routeId(path)}`} key={path} revision={initial.revision}>
          <DraftEditor path={path} />
        </DraftEditorProvider>
        <BackendPanel />
      </main>
    </>
  );
}

const rootElement = document.getElementById('root');
if (!rootElement) throw new Error('Navigation harness root is missing');
createRoot(rootElement).render(<HarnessApp />);
