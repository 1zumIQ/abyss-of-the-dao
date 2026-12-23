'use client';
import { translate } from '@daoyuan/i18n/core';

import { useTranslations } from '@daoyuan/i18n/react';
import { useToast } from '@daoyuan/ui/toast';
import { isPlainPrimaryClick } from '@daoyuan/ui/plain-primary-click';
import { messages } from '../messages';


import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PropsWithChildren,
} from 'react';
import { useSWRConfig } from 'swr';
import * as Deferred from 'effect/Deferred';
import * as Effect from 'effect/Effect';
import * as Exit from 'effect/Exit';
import * as Fiber from 'effect/Fiber';
import * as Result from 'effect/Result';

import { useEffectRunner, useScopedEffect } from '@daoyuan/effect-kit/react';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';

import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain';
import {
  isRetryableWorkshopDataError,
  isWorkshopDataPaused,
  workshopDataMismatch,
} from '@daoyuan/workshop-client/data';
import type { WorkshopAuthorValidationRunTransportV1 } from '@daoyuan/validation/domain';
import {
  sessionHistoryMarker,
  sessionHistoryMarkersEqual,
  sessionHistoryTraversalDelta,
  type SessionHistoryMarker,
} from '@daoyuan/workshop-client/browser/session-history';

import { getEditorShell } from '../api/editor-shell';
import { authoring } from '../api/request';
import { VALIDATION_POLL_MAX_ERRORS } from '../editor/data/validation-polling';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import { DraftWebMcpProvider } from '../webmcp/DraftWebMcpProvider';
import { reportDraftNavigationReplayFailure } from './unanswered-failures';
import type { DraftReleaseCommandResult } from './release-command';
import {
  DraftMutationCoordinator,
  type DraftCommittedOutcomeMatcher,
  type DraftCoordinatorSnapshot,
  type DraftSectionAdapter,
  type DraftSectionRead,
  type DraftSectionSnapshot,
  type DraftStructuralMutationResult,
  type DraftStructuralOperation,
} from './draft-mutation-coordinator';
import { settleBackgroundSave } from './background-save';
import {
  draftNavigationBlockReason,
  draftPendingSaveSectionIds,
  draftTraverseNavigationKey,
} from './navigation-guard';
import { installWorkshopHistoryTracker } from '@daoyuan/workshop-client/browser/session-history-tracker';
import { authoringDataInvalidations } from '../data-keys';

type BrowserNavigateEvent = Event & Readonly<{
  navigationType: string;
  canIntercept: boolean;
  destination: Readonly<{
    sameDocument: boolean;
    key: string;
  }>;
  info: unknown;
}>;

type BrowserNavigationResult = Readonly<{
  committed: Promise<unknown>;
  finished: Promise<unknown>;
}>;

type BrowserNavigation = EventTarget & Readonly<{
  traverseTo: (
    key: string,
    options?: Readonly<{ info?: unknown }>,
  ) => BrowserNavigationResult;
}>;

function browserNavigation(browser: Window): BrowserNavigation | null {
  const candidate = (browser as unknown as { navigation?: unknown }).navigation;
  if (
    !candidate
    || typeof candidate !== 'object'
    || typeof (candidate as Partial<BrowserNavigation>).traverseTo !== 'function'
    || typeof (candidate as Partial<BrowserNavigation>).addEventListener !== 'function'
  ) return null;
  return candidate as BrowserNavigation;
}

/** How a held traversal ends before it is replayed. */
type HeldTraversalEnd = 'closed' | 'superseded';

/**
 * Ends restoring or replaying a held traversal: the editor closed, or another
 * navigation superseded it by landing on an entry the guard cannot redirect
 * from. Neither is a failure, so both are aborts.
 */
function heldTraversalAbandoned(end: HeldTraversalEnd): DOMException {
  return new DOMException(
    end === 'closed'
      ? 'The draft editor closed before the held navigation was replayed'
      : 'Another navigation superseded the held navigation',
    'AbortError',
  );
}

/** A held traversal the popstate guard is waiting to land on. */
type PendingTraversal = Readonly<{
  target: SessionHistoryMarker;
  resolve: () => void;
  reject: (end: HeldTraversalEnd) => void;
}>;

/**
 * Holds a traversal to `target`: the guard settles `pending` when the
 * traversal lands or ends, and `arrived` waits for that answer.
 */
function heldTraversal(target: SessionHistoryMarker): Readonly<{
  pending: PendingTraversal;
  arrived: Effect.Effect<void, DOMException>;
}> {
  const landed = Deferred.makeUnsafe<void, DOMException>();
  return {
    pending: {
      target,
      resolve: () => { Deferred.doneUnsafe(landed, Exit.void); },
      reject: (end) => { Deferred.doneUnsafe(landed, Exit.fail(heldTraversalAbandoned(end))); },
    },
    arrived: Deferred.await(landed),
  };
}

/**
 * Saves every section with pending changes, in order, until one fails while
 * the Draft is blocked. Fails with the first failure, as an `Error`.
 */
function savePendingSections(coordinator: DraftMutationCoordinator): Effect.Effect<void, Error> {
  return Effect.gen(function* () {
    const sectionIds = draftPendingSaveSectionIds(coordinator.getSnapshot());
    let firstFailure: { readonly error: unknown } | null = null;
    for (const sectionId of sectionIds) {
      const saved = yield* Effect.result(portStep(() => coordinator.flush(sectionId)));
      if (Result.isSuccess(saved)) continue;
      firstFailure ??= { error: saved.failure };
      if (coordinator.getSnapshot().blocked) break;
    }
    if (firstFailure === null) return;
    if (firstFailure.error instanceof Error) return yield* Effect.fail(firstFailure.error);
    return yield* Effect.fail(new Error(translate(messages, 'en', "drafteditorprovider.draftSaveDidNotComplete"), { cause: firstFailure.error }));
  });
}

const PUBLICATION_POLL_INTERVAL = '5 seconds';

/**
 * Waits one browser task: a zero-delay timer, so the replay runs after the
 * cancelled navigate dispatch settles, which Chromium requires before
 * `traverseTo` accepts the key. This is a task hop, not timed work, and the
 * editor's one raw timer: a channel message, delivered earlier, is not enough.
 * Interruption clears the timer.
 */
const waitForCanceledNavigationToSettle: Effect.Effect<void> = Effect.callback<void>((resume) => {
  const handle = globalThis.setTimeout(() => { resume(Effect.void); }, 0);
  return Effect.sync(() => { globalThis.clearTimeout(handle); });
});

/**
 * Refreshes the editor in the background. A failed read keeps the read model
 * the author already sees, and focus, reconnecting and the next publication
 * poll each read again. The lifecycle store counts it for the publication card.
 */
function refreshInBackground(refreshEditor: () => Promise<unknown>): Effect.Effect<void> {
  // The author keeps the read model on screen, and the next trigger reads again.
  return Effect.tryPromise(() => refreshEditor()).pipe(Effect.catch(() => Effect.void));
}

/** Reads of the editor that failed since the last one that succeeded. */
type EditorReadFailure = Readonly<{ error: unknown; consecutive: number }>;

type DraftEditorContextValue = Readonly<{
  coordinator: DraftMutationCoordinator;
  editor: WorkshopAuthoringEditorReadModelV1 | null;
  replaceEditor: (editor: WorkshopAuthoringEditorReadModelV1) => boolean;
  refreshEditor: (fresh?: boolean) => Promise<WorkshopAuthoringEditorReadModelV1>;
  publicationReadFailure: Readonly<{ error: unknown }> | null;
  retryPublicationRead: () => void;
  applyReleaseCommand: (result: DraftReleaseCommandResult) => void;
  /** The validation run returned by the latest committed release command. */
  committedValidationRun: Readonly<{ run: WorkshopAuthorValidationRunTransportV1 }> | null;
  shouldDiscardOnUnmount: () => boolean;
  discardAndReload: () => void;
  savePendingChanges: () => Promise<void>;
  prepareProtectedNavigation: () => Promise<boolean>;
  scriptEditingEnabled: boolean;
}>;

const DraftEditorContext = createContext<DraftEditorContextValue | null>(null);

class DraftEditorLifecycleStore {
  readonly #draftId: string;
  #editor: WorkshopAuthoringEditorReadModelV1 | null;
  #readFailure: EditorReadFailure | null = null;
  #refreshGeneration = 0;
  readonly #runner: EffectRunner;
  #refresh: Readonly<{
    generation: number;
    request: Fiber.Fiber<WorkshopAuthoringEditorReadModelV1, unknown>;
  }> | null = null;
  readonly #listeners = new Set<() => void>();

  constructor(
    draftId: string,
    editor: WorkshopAuthoringEditorReadModelV1 | null,
    runner: EffectRunner,
  ) {
    this.#draftId = draftId;
    this.#editor = editor;
    this.#runner = runner;
  }

  readonly getSnapshot = () => this.#editor;

  readonly getReadFailure = () => this.#readFailure;

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  refresh(expectedRevision: () => number, fresh = false): Promise<WorkshopAuthoringEditorReadModelV1> {
    let refresh = this.#refresh;
    if (fresh || !refresh || refresh.generation !== this.#refreshGeneration) {
      const generation = ++this.#refreshGeneration;
      const request = fork(portStep(() => getEditorShell(this.#draftId)).pipe(
        Effect.filterOrFail(
          (next) => next.draft.draftId === this.#draftId,
          () => workshopDataMismatch(
            'The editor read answered with another Draft',
            authoring('get_editor_shell'),
            { code: 'DRAFT_IDENTITY_MISMATCH' },
          ),
        ),
        Effect.tap(() => Effect.sync(() => { this.#settleRead(generation, null); })),
      ), {
        runner: this.#runner,
        // Every caller of this read joins it and receives its failure too.
        onFailure: ({ primary }) => {
          this.#settleRead(generation, {
            error: primary?.error,
            consecutive: (this.#readFailure?.consecutive ?? 0) + 1,
          });
        },
      });
      request.addObserver(() => {
        if (this.#refresh?.generation === generation) this.#refresh = null;
      });
      refresh = { generation, request };
      this.#refresh = refresh;
    }
    const { generation, request } = refresh;
    return runPromise(Fiber.join(request).pipe(Effect.tap((next) => Effect.sync(() => {
      if (generation === this.#refreshGeneration) {
        this.#replaceCurrent(next, expectedRevision());
      }
    }))), { runner: this.#runner });
  }

  /** Records how a read ended, unless a newer read or edit superseded it. */
  #settleRead(generation: number, failure: EditorReadFailure | null): void {
    if (generation !== this.#refreshGeneration || failure === this.#readFailure) return;
    this.#readFailure = failure;
    this.#emit();
  }

  replace(
    next: WorkshopAuthoringEditorReadModelV1,
    expectedRevision: number,
  ): boolean {
    if (next.draft.draftId !== this.#draftId) {
      throw new Error('The editor page passed another Draft to this provider');
    }
    this.#refreshGeneration += 1;
    return this.#replaceCurrent(next, expectedRevision);
  }

  #replaceCurrent(
    next: WorkshopAuthoringEditorReadModelV1,
    expectedRevision: number,
  ): boolean {
    if (next.draft.revision !== expectedRevision) return false;
    this.#editor = next;
    this.#emit();
    return true;
  }

  update(
    transform: (
      current: WorkshopAuthoringEditorReadModelV1,
    ) => WorkshopAuthoringEditorReadModelV1,
  ): void {
    if (!this.#editor) return;
    this.#refreshGeneration += 1;
    this.#editor = transform(this.#editor);
    this.#emit();
  }

  #emit(): void {
    for (const listener of this.#listeners) listener();
  }
}

export interface DraftEditorProviderProps extends PropsWithChildren {
  draftId: string;
  editor?: WorkshopAuthoringEditorReadModelV1;
  revision: number;
  /**
   * Workshop's environment availability of script creation, import and
   * editing entrypoints. Other entry kinds and stored content are unaffected.
   */
  scriptEditingEnabled?: boolean;
}

export function DraftEditorProvider({
  children,
  draftId,
  editor,
  revision,
  scriptEditingEnabled = false,
}: DraftEditorProviderProps) {
  const translateCopy = useTranslations(messages);
  const { showToast, closeToast } = useToast();
  const runner = useEffectRunner();
  const [coordinator] = useState(() => new DraftMutationCoordinator({ draftId, revision, runner }));
  const [editorLifecycle] = useState(() => new DraftEditorLifecycleStore(
    draftId,
    editor ?? null,
    runner,
  ));
  const currentEditor = useSyncExternalStore(
    editorLifecycle.subscribe,
    editorLifecycle.getSnapshot,
    editorLifecycle.getSnapshot,
  );
  const discardOnUnmount = useRef(false);
  const bypassNavigationGuard = useRef(false);
  const navigationPending = useRef(false);
  const [flushPendingNavigation, setFlushPendingNavigation] = useState(false);
  const [navigationToastDismissed, setNavigationToastDismissed] = useState(false);
  if (!flushPendingNavigation && navigationToastDismissed) setNavigationToastDismissed(false);
  const [conflictDialogOpen, setConflictDialogOpen] = useState(false);
  const conflictDecision = useRef<((reload: boolean) => void) | null>(null);
  const conflictDialogReturnFocus = useRef<HTMLElement | null>(null);
  const replaceEditor = useCallback((next: WorkshopAuthoringEditorReadModelV1) => {
    return editorLifecycle.replace(next, coordinator.getSnapshot().revision);
  }, [coordinator, editorLifecycle]);
  const refreshEditor = useCallback((fresh = false) => editorLifecycle.refresh(
    () => coordinator.getSnapshot().revision,
    fresh,
  ), [coordinator, editorLifecycle]);
  const readFailure = useSyncExternalStore(
    editorLifecycle.subscribe,
    editorLifecycle.getReadFailure,
    editorLifecycle.getReadFailure,
  );
  const publicationPending = currentEditor?.stage === 'approved' || currentEditor?.stage === 'publishing';
  // One lost read is made up by the next poll; a failure that repeats, or that
  // reading again cannot fix, leaves the author with an outdated status.
  const publicationReadFailure = publicationPending && readFailure !== null
    && (readFailure.consecutive >= VALIDATION_POLL_MAX_ERRORS || !isRetryableWorkshopDataError(readFailure.error))
    ? readFailure
    : null;
  const retryPublicationRead = useCallback(() => {
    fork(refreshInBackground(refreshEditor), { runner });
  }, [refreshEditor, runner]);
  const { mutate } = useSWRConfig();
  const [committedValidationRun, setCommittedValidationRun] = useState<
    DraftEditorContextValue['committedValidationRun']
  >(null);
  // Agents may validate or submit from any section, while the release section
  // reloads only when mounted, so every release command reports here.
  const applyReleaseCommand = useCallback((result: DraftReleaseCommandResult) => {
    // A fresh wrapper lets the validation view adopt even an identical run.
    setCommittedValidationRun({
      run: result.command === 'validate_draft' ? result.run : result.outcome.validation,
    });
    for (const key of authoringDataInvalidations.packageChanged()) {
      void mutate(key);
    }
    if (result.command !== 'submit_draft' || result.outcome.outcome !== 'submitted') return;
    const { submission } = result.outcome;
    editorLifecycle.update((current) => ({
      ...current,
      stage: 'awaiting_review',
      draft: { ...current.draft, frozen: true },
      submission: {
        submissionId: submission.submissionId,
        version: submission.version,
        submittedAt: submission.submittedAt,
      },
      permissions: {
        ...current.permissions,
        canEdit: false,
        canValidate: false,
        canSubmit: false,
      },
    }));
    fork(refreshInBackground(refreshEditor), { runner });
  }, [editorLifecycle, mutate, refreshEditor, runner]);
  const shouldDiscardOnUnmount = useCallback(() => discardOnUnmount.current, []);
  const discardAndReload = useCallback(() => {
    // The author confirmed discarding local input; reload without the native
    // beforeunload prompt and let the coordinator's blocked state reset fresh.
    discardOnUnmount.current = true;
    window.location.reload();
  }, []);
  // Conflict resolution is a page-level decision: the dialog stays open until
  // the author picks, and every guarded entry point (link click, history
  // traversal) awaits the same decision callback.
  const rememberConflictDialogReturnFocus = useCallback(() => {
    const activeElement = document.activeElement;
    conflictDialogReturnFocus.current = activeElement instanceof HTMLElement
      ? activeElement
      : null;
  }, []);
  const requestConflictDecision = useCallback(() => Effect.callback<boolean>((resume) => {
    conflictDecision.current?.(false);
    conflictDecision.current = (reload) => { resume(Effect.succeed(reload)); };
    rememberConflictDialogReturnFocus();
    setConflictDialogOpen(true);
  }), [rememberConflictDialogReturnFocus]);
  const handleConflictDialogChange = useCallback((open: boolean) => {
    setConflictDialogOpen(open);
    if (!open) {
      conflictDecision.current?.(false);
      conflictDecision.current = null;
    }
  }, []);
  const handleConflictConfirm = useCallback(() => {
    conflictDecision.current?.(true);
    conflictDecision.current = null;
    discardAndReload();
  }, [discardAndReload]);
  const restoreConflictDialogFocus = useCallback((event: Event) => {
    const returnFocus = conflictDialogReturnFocus.current;
    conflictDialogReturnFocus.current = null;
    if (!returnFocus?.isConnected) return;
    event.preventDefault();
    returnFocus.focus();
  }, []);
  const savePendingChanges = useCallback(
    (): Promise<void> => runPromise(savePendingSections(coordinator), { runner }),
    [coordinator, runner],
  );
  const prepareProtectedNavigation = useCallback((): Promise<boolean> => runPromise(Effect.gen(function* () {
    if (navigationPending.current) return false;
    const reason = draftNavigationBlockReason(coordinator.getSnapshot());
    if (!reason) return true;
    if (reason === 'conflict') {
      rememberConflictDialogReturnFocus();
      setConflictDialogOpen(true);
      return false;
    }

    navigationPending.current = true;
    setFlushPendingNavigation(true);
    return yield* savePendingSections(coordinator).pipe(
      Effect.map(() => draftNavigationBlockReason(coordinator.getSnapshot()) === null),
      // Failed saves retain their local values and visible recovery state.
      Effect.orElseSucceed(() => false),
      Effect.ensuring(Effect.sync(() => {
        navigationPending.current = false;
        setFlushPendingNavigation(false);
      })),
    );
  }), { runner }), [coordinator, rememberConflictDialogReturnFocus, runner]);
  const contextValue = useMemo(() => ({
    coordinator,
    editor: currentEditor,
    replaceEditor,
    refreshEditor,
    publicationReadFailure,
    retryPublicationRead,
    applyReleaseCommand,
    committedValidationRun,
    shouldDiscardOnUnmount,
    discardAndReload,
    savePendingChanges,
    prepareProtectedNavigation,
    scriptEditingEnabled,
  }), [
    applyReleaseCommand,
    committedValidationRun,
    coordinator,
    currentEditor,
    discardAndReload,
    prepareProtectedNavigation,
    publicationReadFailure,
    refreshEditor,
    replaceEditor,
    retryPublicationRead,
    savePendingChanges,
    shouldDiscardOnUnmount,
  ]);
  const editorEnabled = currentEditor !== null;

  useEffect(() => {
    if (editor) replaceEditor(editor);
  }, [editor, replaceEditor]);

  useEffect(() => {
    if (!editorEnabled) return undefined;
    const refresh = () => {
      if (isWorkshopDataPaused()) return;
      fork(refreshInBackground(refreshEditor), { runner });
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [editorEnabled, refreshEditor, runner]);

  // Publication runs on the server; poll until its stage settles, one read at
  // a time, five seconds after the previous read finished.
  useScopedEffect(() => {
    if (!publicationPending) return Effect.void;
    return Effect.sleep(PUBLICATION_POLL_INTERVAL).pipe(
      Effect.andThen(Effect.suspend(() => isWorkshopDataPaused() ? Effect.void : refreshInBackground(refreshEditor))),
      Effect.forever,
    );
  }, [publicationPending, refreshEditor]);

  useEffect(() => {
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (discardOnUnmount.current) return;
      if (draftNavigationBlockReason(coordinator.getSnapshot()) === null) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [coordinator]);

  useEffect(() => {
    let active = true;
    /** Resolves true only when the intended traversal may be replayed. */
    const prepareTraversal = (
      reason: 'dirty' | 'saving' | 'conflict',
    ): Effect.Effect<boolean> => {
      if (reason === 'conflict') {
        // Conflict cannot be fixed by saving: the confirm dialog either reloads
        // the page (handleConflictConfirm) or keeps the author in place, so the
        // traversal itself is always abandoned here.
        return requestConflictDecision().pipe(Effect.as(false));
      }
      return savePendingSections(coordinator).pipe(
        Effect.map(() => draftNavigationBlockReason(coordinator.getSnapshot()) === null),
        // The coordinator retains the local value and publishes the failure state.
        Effect.orElseSucceed(() => false),
      );
    };
    /** Ends a held navigation: its failure is reported, and the guard opens again. */
    const settleHeldNavigation = (replay: Effect.Effect<void, unknown>) => {
      fork(replay.pipe(Effect.ensuring(Effect.sync(() => {
        navigationPending.current = false;
        setFlushPendingNavigation(false);
      }))), { runner, onFailure: ({ primary }) => { reportDraftNavigationReplayFailure(primary?.error); } });
    };

    const navigation = browserNavigation(window);
    if (navigation) {
      const bypassToken = {};
      const navigate = (rawEvent: Event) => {
        const event = rawEvent as BrowserNavigateEvent;
        const targetKey = draftTraverseNavigationKey(event);
        if (!targetKey || event.info === bypassToken) return;
        if (navigationPending.current) {
          event.preventDefault();
          return;
        }
        const reason = draftNavigationBlockReason(coordinator.getSnapshot());
        if (!reason) return;

        // Cancel before the browser changes entries. The stable destination key
        // makes Back, Forward, and history.go(n) equivalent and replayable.
        event.preventDefault();
        navigationPending.current = true;
        if (reason !== 'conflict') setFlushPendingNavigation(true);
        settleHeldNavigation(Effect.gen(function* () {
          if (!(yield* prepareTraversal(reason)) || !active) return;
          // Chromium rejects traverseTo(destination.key) while the canceled
          // navigate dispatch is still settling, even though the key remains
          // in navigation.entries(). Replay from the next task instead.
          yield* waitForCanceledNavigationToSettle;
          if (!active) return;
          const result = navigation.traverseTo(targetKey, { info: bypassToken });
          yield* awaitPort(result.committed);
          // A later navigation or a stopped load may abort the replay after it
          // committed; the browser then shows wherever that one led.
          yield* Effect.forkDetach(awaitPort(result.finished).pipe(
            Effect.catch((error) => Effect.sync(() => { reportDraftNavigationReplayFailure(error); })),
          ));
          // A replay the browser refuses leaves the author on this page with
          // their changes saved, which is the outcome of declining to leave.
        }));
      };

      navigation.addEventListener('navigate', navigate);
      return () => {
        active = false;
        navigation.removeEventListener('navigate', navigate);
      };
    }

    // The persistent /workshop shell installs this before any dashboard/create
    // navigation. Calling again keeps direct component rendering defensive.
    const tracker = installWorkshopHistoryTracker(window);
    const history = window.history;
    let currentMarker = tracker.current ?? sessionHistoryMarker(history.state);
    let reboundTarget: SessionHistoryMarker | null = null;
    let restoring: PendingTraversal | null = null;
    let replaying: PendingTraversal | null = null;

    const setCurrentMarker = (marker: SessionHistoryMarker | null) => {
      currentMarker = marker;
      tracker.current = marker;
    };

    const redirectToMarker = (
      event: PopStateEvent,
      from: SessionHistoryMarker | null,
      target: SessionHistoryMarker,
    ): boolean => {
      const correction = sessionHistoryTraversalDelta(from, target);
      if (correction === null) return false;
      event.stopImmediatePropagation();
      if (correction !== 0) history.go(correction);
      return true;
    };

    const popState = (event: PopStateEvent) => {
      const destination = sessionHistoryMarker(event.state);

      if (replaying) {
        if (sessionHistoryMarkersEqual(destination, replaying.target)) {
          const { resolve } = replaying;
          replaying = null;
          setCurrentMarker(destination);
          resolve();
          return;
        }
        if (redirectToMarker(event, destination, replaying.target)) return;
        const { reject } = replaying;
        replaying = null;
        setCurrentMarker(destination);
        reject('superseded');
        return;
      }

      if (restoring) {
        if (sessionHistoryMarkersEqual(destination, restoring.target)) {
          event.stopImmediatePropagation();
          const { resolve } = restoring;
          restoring = null;
          setCurrentMarker(destination);
          resolve();
          return;
        }
        if (redirectToMarker(event, destination, restoring.target)) return;
        const { reject } = restoring;
        restoring = null;
        setCurrentMarker(destination);
        reject('superseded');
        return;
      }

      if (reboundTarget) {
        if (sessionHistoryMarkersEqual(destination, reboundTarget)) {
          event.stopImmediatePropagation();
          setCurrentMarker(destination);
          reboundTarget = null;
          return;
        }
        if (redirectToMarker(event, destination, reboundTarget)) return;
        reboundTarget = null;
        setCurrentMarker(destination);
        return;
      }

      const delta = sessionHistoryTraversalDelta(currentMarker, destination);
      if (delta === null || delta === 0) {
        // popstate is post-commit. Without two markers from the same tracked
        // segment, direction is unknowable; never fabricate a delta. Ordinary
        // Workshop SPA entries are marked by the persistent shell; genuinely
        // unknown same-document traversals must remain native to avoid URL/UI drift.
        setCurrentMarker(destination);
        return;
      }

      if (navigationPending.current) {
        event.stopImmediatePropagation();
        reboundTarget = currentMarker;
        history.go(-delta);
        return;
      }

      const reason = draftNavigationBlockReason(coordinator.getSnapshot());
      if (!reason) {
        setCurrentMarker(destination);
        return;
      }

      event.stopImmediatePropagation();
      navigationPending.current = true;
      if (reason !== 'conflict') setFlushPendingNavigation(true);
      const origin = currentMarker!;
      const intendedDestination = destination!;
      const restored = heldTraversal(origin);
      restoring = restored.pending;
      history.go(-delta);

      settleHeldNavigation(Effect.gen(function* () {
        yield* restored.arrived;
        if (!(yield* prepareTraversal(reason)) || !active) return;
        const replayed = heldTraversal(intendedDestination);
        replaying = replayed.pending;
        history.go(delta);
        yield* replayed.arrived;
        // Restoring or replaying fails with an abort when the provider
        // unmounts or another navigation supersedes this one, which then
        // decides where the author is.
      }));
    };

    window.addEventListener('popstate', popState, true);
    return () => {
      active = false;
      window.removeEventListener('popstate', popState, true);
      restoring?.reject('closed');
      replaying?.reject('closed');
      restoring = null;
      replaying = null;
    };
  }, [coordinator, requestConflictDecision, runner]);

  useEffect(() => {
    const replayNavigation = (anchor: HTMLAnchorElement) => {
      bypassNavigationGuard.current = true;
      anchor.click();
      // A detached anchor does not pass through the document capture listener.
      if (bypassNavigationGuard.current) bypassNavigationGuard.current = false;
    };

    const saveThenReplay = (anchor: HTMLAnchorElement) => {
      fork(portStep(() => prepareProtectedNavigation()).pipe(
        Effect.flatMap((ready) => Effect.sync(() => { if (ready) replayNavigation(anchor); })),
      ), { runner });
    };

    const guardInternalNavigation = (event: MouseEvent) => {
      if (!isPlainPrimaryClick(event)) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const anchor = target.closest('a[href]');
      if (
        !(anchor instanceof HTMLAnchorElement)
        || anchor.target === '_blank'
        || anchor.hasAttribute('download')
      ) return;
      const destination = new URL(anchor.href, window.location.href);
      if (destination.origin !== window.location.origin) return;
      const current = new URL(window.location.href);
      if (
        destination.pathname === current.pathname
        && destination.search === current.search
      ) return;
      if (bypassNavigationGuard.current) {
        bypassNavigationGuard.current = false;
        return;
      }
      if (navigationPending.current) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        return;
      }
      const reason = draftNavigationBlockReason(coordinator.getSnapshot());
      if (!reason) return;

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      saveThenReplay(anchor);
    };
    document.addEventListener('click', guardInternalNavigation, true);
    return () => document.removeEventListener('click', guardInternalNavigation, true);
  }, [coordinator, prepareProtectedNavigation, runner]);

  useEffect(() => {
    if (flushPendingNavigation && !navigationToastDismissed) {
      showToast({
        id: 'workshop-draft-nav-pending',
        message: translateCopy("drafteditorprovider.savingChangesNavigationWillContinueAutomatically"),
        tone: 'info',
        persistent: true,
        onDismiss: () => setNavigationToastDismissed(true),
      });
    } else {
      closeToast('workshop-draft-nav-pending');
    }
  }, [flushPendingNavigation, navigationToastDismissed, translateCopy, showToast, closeToast]);
  useEffect(() => () => closeToast('workshop-draft-nav-pending'), [closeToast]);

  return (
    <DraftEditorContext.Provider value={contextValue}>
      <DraftWebMcpProvider
        coordinator={coordinator}
        editor={currentEditor ?? undefined}
        applyReleaseCommand={applyReleaseCommand}
        scriptEditingEnabled={scriptEditingEnabled}
      >
        {children}
      </DraftWebMcpProvider>
      <ConfirmDialog
        open={conflictDialogOpen}
        onOpenChange={handleConflictDialogChange}
        title={translateCopy("drafteditorprovider.versionConflict")}
        description={translateCopy("drafteditorprovider.thisDraftWasChangedElsewhereReloadingRetrievesTheLatest")}
        confirmLabel={translateCopy("drafteditorprovider.reload")}
        destructive
        onConfirm={handleConflictConfirm}
        onCloseAutoFocus={restoreConflictDialogFocus}
      />
    </DraftEditorContext.Provider>
  );
}

export function useDraftEditorLifecycle() {
  const context = useContext(DraftEditorContext);
  if (!context?.editor) {
    throw new Error('useDraftEditorLifecycle requires an editor-enabled DraftEditorProvider');
  }
  return {
    editor: context.editor,
    replaceEditor: context.replaceEditor,
    refreshEditor: context.refreshEditor,
    /** Set while a publication runs and its status cannot be read. */
    publicationReadFailure: context.publicationReadFailure,
    retryPublicationRead: context.retryPublicationRead,
    applyReleaseCommand: context.applyReleaseCommand,
  } as const;
}

/** The Draft's editor read model, or null under a provider that carries none (section-only trees). */
export function useOptionalDraftEditor(): WorkshopAuthoringEditorReadModelV1 | null {
  return useContext(DraftEditorContext)?.editor ?? null;
}

/** Whether Workshop currently offers script creation, import and editing. */
export function useDraftScriptEditingEnabled(): boolean {
  return useContext(DraftEditorContext)?.scriptEditingEnabled ?? false;
}

/** Latest validation run a committed validate or submit command returned. */
export function useDraftCommittedValidationRun(): DraftEditorContextValue['committedValidationRun'] {
  return useContext(DraftEditorContext)?.committedValidationRun ?? null;
}

export function useDraftCoordinator(): DraftMutationCoordinator {
  const context = useContext(DraftEditorContext);
  if (!context) {
    throw new Error('useDraftCoordinator must be used within DraftEditorProvider');
  }
  return context.coordinator;
}

/** Flushes pending edits before a programmatic route leaves the draft editor. */
export function useDraftProtectedNavigation(): () => Promise<boolean> {
  const context = useContext(DraftEditorContext);
  if (!context) {
    throw new Error('useDraftProtectedNavigation must be used within DraftEditorProvider');
  }
  return context.prepareProtectedNavigation;
}

/** Immediately retries every section with pending or failed save work. */
export function useDraftSavePendingChanges(): () => Promise<void> {
  const context = useContext(DraftEditorContext);
  if (!context) {
    throw new Error('useDraftSavePendingChanges must be used within DraftEditorProvider');
  }
  return context.savePendingChanges;
}

/** Discards local input and reloads the latest draft after a confirmed conflict. */
export function useDraftDiscardAndReload(): () => void {
  const context = useContext(DraftEditorContext);
  if (!context) {
    throw new Error('useDraftDiscardAndReload must be used within DraftEditorProvider');
  }
  return context.discardAndReload;
}

export function useDraftCoordinatorSnapshot(): DraftCoordinatorSnapshot {
  const coordinator = useDraftCoordinator();
  return useSyncExternalStore(
    coordinator.subscribe,
    coordinator.getSnapshot,
    coordinator.getSnapshot,
  );
}

export function useDraftCoordinatorSelector<Value>(
  selector: (snapshot: DraftCoordinatorSnapshot) => Value,
): Value {
  const coordinator = useDraftCoordinator();
  const getSelectedSnapshot = useCallback(
    () => selector(coordinator.getSnapshot()),
    [coordinator, selector],
  );
  return useSyncExternalStore(
    coordinator.subscribe,
    getSelectedSnapshot,
    getSelectedSnapshot,
  );
}

export function useDraftSectionSnapshot<Value>(
  sectionId: string | null,
): DraftSectionSnapshot<Value> | undefined {
  const coordinator = useDraftCoordinator();
  const subscribe = useCallback(
    (listener: () => void) => sectionId === null
      ? () => undefined
      : coordinator.subscribeSection(sectionId, listener),
    [coordinator, sectionId],
  );
  const getSnapshot = useCallback(
    () => sectionId === null
      ? undefined
      : coordinator.getSectionSnapshot<Value>(sectionId),
    [coordinator, sectionId],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export type DraftSectionController<Value> = Readonly<{
  /** Snapshot owned by the current render. */
  readonly snapshot: DraftSectionSnapshot<Value>;
  /** Read after an awaited operation when the initiating render may be stale. */
  readSnapshot(): DraftSectionSnapshot<Value>;
  update: (value: Value) => void;
  flush: () => Promise<void>;
  structural: (
    operation: DraftStructuralOperation,
    mutate: (expectedRevision: number) => Promise<DraftStructuralMutationResult>,
    reloadSectionIds?: readonly string[],
    /** Confirms a committed command from the read after its response was lost. */
    matchCommitted?: DraftCommittedOutcomeMatcher<Value>,
  ) => Promise<void>;
}>;

export function useDraftSection<Value>(
  sectionId: string,
  initial: DraftSectionRead<Value>,
  adapter: DraftSectionAdapter<Value>,
): DraftSectionController<Value> {
  const context = useContext(DraftEditorContext);
  if (!context) {
    throw new Error('useDraftSection must be used within DraftEditorProvider');
  }
  const { coordinator, shouldDiscardOnUnmount } = context;
  const runner = useEffectRunner();
  const [firstRead] = useState(initial);
  const [stableAdapter] = useState(adapter);
  useEffect(() => {
    coordinator.register(sectionId, firstRead, stableAdapter);
    return () => {
      const section = coordinator.getSnapshot().sections[sectionId];
      if (
        !shouldDiscardOnUnmount()
        &&
        !coordinator.getSnapshot().blocked
        && section
        && section.generation !== section.savedGeneration
      ) {
        settleBackgroundSave(coordinator.flush(sectionId), runner);
      }
      coordinator.unregister(sectionId);
    };
  }, [coordinator, firstRead, runner, sectionId, shouldDiscardOnUnmount, stableAdapter]);

  const subscribe = useCallback(
    (listener: () => void) => coordinator.subscribeSection(sectionId, listener),
    [coordinator, sectionId],
  );
  const fallbackSnapshot = useMemo<DraftSectionSnapshot<Value>>(() => Object.freeze({
    value: firstRead.value,
    generation: 0,
    savedGeneration: 0,
    state: 'clean',
    message: null,
  }), [firstRead.value]);
  const getSectionSnapshot = useCallback(
    () => coordinator.getSectionSnapshot<Value>(sectionId) ?? fallbackSnapshot,
    [coordinator, fallbackSnapshot, sectionId],
  );
  const snapshot = useSyncExternalStore(
    subscribe,
    getSectionSnapshot,
    getSectionSnapshot,
  );
  const update = useCallback(
    (value: Value) => coordinator.update(sectionId, value),
    [coordinator, sectionId],
  );
  const flush = useCallback(
    () => coordinator.flush(sectionId),
    [coordinator, sectionId],
  );
  const structural = useCallback((
    operation: DraftStructuralOperation,
    mutate: (expectedRevision: number) => Promise<DraftStructuralMutationResult>,
    reloadSectionIds?: readonly string[],
    matchCommitted?: DraftCommittedOutcomeMatcher<Value>,
  ) => coordinator.structural(
      sectionId,
      operation,
      mutate,
      reloadSectionIds,
      matchCommitted,
    ), [coordinator, sectionId]);

  return useMemo(() => Object.freeze({
    snapshot,
    readSnapshot: getSectionSnapshot,
    update,
    flush,
    structural,
  }), [
    flush,
    getSectionSnapshot,
    snapshot,
    structural,
    update,
  ]);
}
