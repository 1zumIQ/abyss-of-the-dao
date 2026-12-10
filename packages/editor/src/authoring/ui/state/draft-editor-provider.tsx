'use client';
import { translate } from '@daoyuan/i18n/core';

import { useTranslations } from '@daoyuan/i18n/react';
import { useToast } from '@daoyuan/ui/toast';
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
import * as Effect from 'effect/Effect';

import { useEffectRunner, useScopedEffect } from '@daoyuan/effect-kit/react';
import { fork, runPromise } from '@daoyuan/effect-kit/run';

import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain';
import { isWorkshopDataPaused } from '@daoyuan/workshop-client/data';
import type { WorkshopAuthorValidationRunTransportV1 } from '@daoyuan/validation/domain';
import {
  sessionHistoryMarker,
  sessionHistoryMarkersEqual,
  sessionHistoryTraversalDelta,
  type SessionHistoryMarker,
} from '@daoyuan/workshop-client/browser/session-history';

import { getEditorShell } from '../api/editor-shell';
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
 * poll each read again, so the failure needs nothing more here.
 */
function refreshInBackground(refreshEditor: () => Promise<unknown>): Effect.Effect<void> {
  // The author keeps the read model on screen, and the next trigger reads again.
  return Effect.tryPromise(() => refreshEditor()).pipe(Effect.catch(() => Effect.void));
}

type DraftEditorContextValue = Readonly<{
  coordinator: DraftMutationCoordinator;
  editor: WorkshopAuthoringEditorReadModelV1 | null;
  replaceEditor: (editor: WorkshopAuthoringEditorReadModelV1) => boolean;
  refreshEditor: (fresh?: boolean) => Promise<WorkshopAuthoringEditorReadModelV1>;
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
  #refreshGeneration = 0;
  #refresh: Readonly<{
    generation: number;
    request: Promise<WorkshopAuthoringEditorReadModelV1>;
  }> | null = null;
  readonly #listeners = new Set<() => void>();

  constructor(
    draftId: string,
    editor: WorkshopAuthoringEditorReadModelV1 | null,
  ) {
    this.#draftId = draftId;
    this.#editor = editor;
  }

  readonly getSnapshot = () => this.#editor;

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  refresh(expectedRevision: () => number, fresh = false): Promise<WorkshopAuthoringEditorReadModelV1> {
    let refresh = this.#refresh;
    if (fresh || !refresh || refresh.generation !== this.#refreshGeneration) {
      const generation = ++this.#refreshGeneration;
      const request = getEditorShell(this.#draftId).finally(() => {
        if (this.#refresh?.generation === generation) this.#refresh = null;
      });
      refresh = { generation, request };
      this.#refresh = refresh;
    }
    const { generation, request } = refresh;
    return request.then((next) => {
      if (generation === this.#refreshGeneration) {
        this.#replaceCurrent(next, expectedRevision());
      }
      return next;
    });
  }

  replace(
    next: WorkshopAuthoringEditorReadModelV1,
    expectedRevision: number,
  ): boolean {
    this.#refreshGeneration += 1;
    return this.#replaceCurrent(next, expectedRevision);
  }

  #replaceCurrent(
    next: WorkshopAuthoringEditorReadModelV1,
    expectedRevision: number,
  ): boolean {
    if (next.draft.draftId !== this.#draftId) {
      throw new Error('Draft editor refresh returned a different Draft identity');
    }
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
  const [coordinator] = useState(() => new DraftMutationCoordinator({ draftId, revision }));
  const [editorLifecycle] = useState(() => new DraftEditorLifecycleStore(
    draftId,
    editor ?? null,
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
  const requestConflictDecision = useCallback(() => new Promise<boolean>((resolve) => {
    conflictDecision.current?.(false);
    conflictDecision.current = resolve;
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
  const savePendingChanges = useCallback(async (): Promise<void> => {
    const sectionIds = draftPendingSaveSectionIds(coordinator.getSnapshot());
    let firstFailure: { readonly error: unknown } | null = null;
    for (const sectionId of sectionIds) {
      try {
        await coordinator.flush(sectionId);
      } catch (error) {
        firstFailure ??= { error };
        if (coordinator.getSnapshot().blocked) break;
      }
    }
    if (firstFailure === null) return;
    if (firstFailure.error instanceof Error) throw firstFailure.error;
    throw new Error(translate(messages, 'en', "drafteditorprovider.draftSaveDidNotComplete"), { cause: firstFailure.error });
  }, [coordinator]);
  const prepareProtectedNavigation = useCallback(async (): Promise<boolean> => {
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
    try {
      await savePendingChanges();
      return draftNavigationBlockReason(coordinator.getSnapshot()) === null;
    } catch {
      // Failed saves retain their local values and visible recovery state.
      return false;
    } finally {
      navigationPending.current = false;
      setFlushPendingNavigation(false);
    }
  }, [coordinator, rememberConflictDialogReturnFocus, savePendingChanges]);
  const contextValue = useMemo(() => ({
    coordinator,
    editor: currentEditor,
    replaceEditor,
    refreshEditor,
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
    refreshEditor,
    replaceEditor,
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
  const publicationPending = currentEditor?.stage === 'approved' || currentEditor?.stage === 'publishing';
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
      if (!coordinator.shouldWarnBeforeUnload()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [coordinator]);

  useEffect(() => {
    let active = true;
    /** Resolves true only when the intended traversal may be replayed. */
    const prepareTraversal = async (
      reason: 'dirty' | 'saving' | 'conflict',
    ): Promise<boolean> => {
      if (reason === 'conflict') {
        // Conflict cannot be fixed by saving: the confirm dialog either reloads
        // the page (handleConflictConfirm) or keeps the author in place, so the
        // traversal itself is always abandoned here.
        await requestConflictDecision();
        return false;
      }
      try {
        await savePendingChanges();
        return draftNavigationBlockReason(coordinator.getSnapshot()) === null;
      } catch {
        // The coordinator retains the local value and publishes the failure state.
        return false;
      }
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
        void (async () => {
          if (!await prepareTraversal(reason) || !active) return;
          // Chromium rejects traverseTo(destination.key) while the canceled
          // navigate dispatch is still settling, even though the key remains
          // in navigation.entries(). Replay from the next task instead.
          await runPromise(waitForCanceledNavigationToSettle);
          if (!active) return;
          const result = navigation.traverseTo(targetKey, { info: bypassToken });
          await result.committed;
          // A later navigation or a stopped load may abort the replay after it
          // committed; the browser then shows wherever that one led.
          void result.finished.catch(reportDraftNavigationReplayFailure);
          // A replay the browser refuses leaves the author on this page with
          // their changes saved, which is the outcome of declining to leave.
        })().catch(reportDraftNavigationReplayFailure).finally(() => {
          navigationPending.current = false;
          setFlushPendingNavigation(false);
        });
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
    type PendingTraversal = {
      target: SessionHistoryMarker;
      resolve: () => void;
      reject: (end: HeldTraversalEnd) => void;
    };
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
      const restored = new Promise<void>((resolve, reject) => {
        restoring = { target: origin, resolve, reject: (end) => reject(heldTraversalAbandoned(end)) };
      });
      history.go(-delta);

      void (async () => {
        await restored;
        if (!await prepareTraversal(reason) || !active) return;
        const replayed = new Promise<void>((resolve, reject) => {
          replaying = {
            target: intendedDestination,
            resolve,
            reject: (end) => reject(heldTraversalAbandoned(end)),
          };
        });
        history.go(delta);
        await replayed;
        // Restoring or replaying rejects with an abort when the provider
        // unmounts or another navigation supersedes this one, which then
        // decides where the author is.
      })().catch(reportDraftNavigationReplayFailure).finally(() => {
        navigationPending.current = false;
        setFlushPendingNavigation(false);
      });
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
  }, [coordinator, requestConflictDecision, savePendingChanges]);

  useEffect(() => {
    const replayNavigation = (anchor: HTMLAnchorElement) => {
      bypassNavigationGuard.current = true;
      anchor.click();
      // A detached anchor does not pass through the document capture listener.
      if (bypassNavigationGuard.current) bypassNavigationGuard.current = false;
    };

    const saveThenReplay = async (anchor: HTMLAnchorElement) => {
      if (await prepareProtectedNavigation()) replayNavigation(anchor);
    };

    const guardInternalNavigation = (event: MouseEvent) => {
      if (
        event.defaultPrevented
        || event.button !== 0
        || event.metaKey
        || event.ctrlKey
        || event.shiftKey
        || event.altKey
      ) return;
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
      void saveThenReplay(anchor);
    };
    document.addEventListener('click', guardInternalNavigation, true);
    return () => document.removeEventListener('click', guardInternalNavigation, true);
  }, [coordinator, prepareProtectedNavigation]);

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
    applyReleaseCommand: context.applyReleaseCommand,
  } as const;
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
