// @vitest-environment jsdom

import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { translate } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { uiMessages } from '@daoyuan/ui/messages';
import { ToastProvider } from '@daoyuan/ui/toast';

import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain';
import type { WorkshopAuthorSubmitDraftOutcomeTransportV1, WorkshopAuthorValidationRunTransportV1 } from '@daoyuan/validation/domain';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';
import { installWebMcpHost, removeWebMcpHosts, type InstallWebMcpHostOptions } from '@daoyuan/webmcp/testing/browser-host';
import { withSessionHistoryMarker, type SessionHistoryMarker } from '@daoyuan/workshop-client/browser/session-history';
import { installWorkshopHistoryTracker } from '@daoyuan/workshop-client/browser/session-history-tracker';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { useDraftWebMcpSectionPort, useDraftWebMcpStructuralAnchor } from '../webmcp/DraftWebMcpProvider';
import { workshopDraftWebMcpValueSchemas } from '../webmcp/draft-tool-contracts';
import {
  DraftEditorProvider,
  useDraftEditorLifecycle,
  useDraftCoordinatorSelector,
  useDraftSection,
  type DraftSectionController,
} from './draft-editor-provider';
import { messages } from '../messages';
import type { DraftSectionAdapter } from './draft-mutation-coordinator';

type Value = Readonly<{ text: string }>;
type Editor = WorkshopAuthoringEditorReadModelV1;

function editor(overrides: Partial<Editor> = {}): Editor {
  return {
    package: {
      packageRecordId: '01890f00-0000-7000-8000-000000000001',
      packageId: 'mod:test',
      packageType: 'mod',
      slug: 'test_mod',
      removedAt: null,
    },
    stage: 'draft',
    draft: {
      draftId: '01890f00-0000-7000-8000-000000000002',
      revision: 1,
      displayName: '当前标题',
      frozen: false,
      updatedAt: '2026-08-29T00:00:00+08:00',
    },
    contentSummary: {
      dependencyCount: 0,
      conflictCount: 0,
      entryCount: 0,
      assetCount: 0,
      styleCount: 0,
      hasReadme: false,
    },
    baseRelease: null,
    latestRelease: null,
    validation: null,
    validationUnavailable: false,
    submission: null,
    rejection: null,
    publication: null,
    permissions: {
      canEdit: true,
      canValidate: true,
      canSubmit: true,
      canDeletePackage: true,
      canCreateRejectedRevision: false,
      canCreateNextVersion: false,
      canViewPrivateAssets: true,
    },
    ...overrides,
  };
}

const lockedPermissions = { canEdit: false, canValidate: false, canSubmit: false } as const;

const submittedOutcome: Extract<
  WorkshopAuthorSubmitDraftOutcomeTransportV1,
  { outcome: 'submitted' }
> = {
  outcome: 'submitted',
  submission: {
    submissionId: '01890f00-0000-7000-8000-000000000003',
    version: '1.0.0',
    workItemStatus: 'awaiting_review',
    submittedAt: '2026-08-29T00:01:00+08:00',
    changed: true,
  },
  validation: {
    purpose: 'submission_evidence',
    validationRunId: 'validation_run_test',
    revision: 1,
    rulesetVersion: 'rules-v1',
    matchesDraftRevision: true,
    staleReasons: [],
    isStale: false,
    status: 'completed',
    summary: {
      errorCount: 0,
      warningCount: 0,
      infoCount: 0,
      gate: 'passed',
    },
    canSubmit: false,
  },
};

/** In-memory editor read endpoint: serves the current editor; reads can be held in order. */
function createEditorServer(initial: Editor) {
  let current = initial;
  const reads: string[] = [];
  const holds: Promise<void>[] = [];
  const fetchStub = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    if (!path.endsWith('/editor')) throw new Error(`Unhandled request ${path}`);
    reads.push(path);
    // The read sees the state when it arrives; a held response is delivered later.
    const body = current;
    const hold = holds.shift();
    if (hold) await hold;
    return Response.json({ schemaVersion: 1, data: body });
  });
  return {
    fetch: fetchStub,
    reads,
    serve(next: Editor) { current = next; },
    /** Holds the next unheld read until the returned release is called. */
    hold() {
      let release!: () => void;
      holds.push(new Promise<void>((resolve) => { release = resolve; }));
      return () => act(async () => { release(); await Promise.resolve(); });
    },
  };
}

let server: ReturnType<typeof createEditorServer>;
const clock = installEffectTestClock();

function lifecycleWrapper(initial: Editor) {
  return ({ children }: Readonly<{ children: ReactNode }>) => (
    <clock.Provider>
      <DraftEditorProvider draftId={initial.draft.draftId} editor={initial} revision={initial.draft.revision}>
        {children}
      </DraftEditorProvider>
    </clock.Provider>
  );
}

function renderLifecycle(initial: Editor) {
  server = createEditorServer(initial);
  vi.stubGlobal('fetch', server.fetch);
  return renderHook(() => useDraftEditorLifecycle(), { wrapper: lifecycleWrapper(initial) });
}

/** The history state the Workshop tracker writes for an entry at `marker`. */
function sessionStateAt(marker: SessionHistoryMarker): unknown {
  return withSessionHistoryMarker(null, marker);
}

const sectionAdapter = (text: string): DraftSectionAdapter<Value> => ({
  load: async () => ({ revision: 1, value: { text } }),
  save: async (_value, revision) => ({ revision: revision + 1, changed: true }),
});

afterEach(() => {
  vi.unstubAllGlobals();
  removeWebMcpHosts();
});

describe('DraftEditorProvider navigation saves', () => {
  it('keeps dismissed navigation-save progress quiet across language changes', async () => {
    let finishSave!: (result: Readonly<{ revision: number; changed: boolean }>) => void;
    const adapter: DraftSectionAdapter<Value> = {
      ...sectionAdapter('basic'),
      save: () => new Promise((resolve) => { finishSave = resolve; }),
    };
    let section!: DraftSectionController<Value>;
    function NavigationProbe() {
      section = useDraftSection('basic', { revision: 1, value: { text: 'basic' } }, adapter);
      return <a href="/next" onClick={(event) => event.preventDefault()}>Leave draft</a>;
    }
    render(<LocaleProvider><ToastProvider>
      <DraftEditorProvider draftId="draft-navigation" revision={1}><NavigationProbe /></DraftEditorProvider>
    </ToastProvider></LocaleProvider>);
    act(() => section.update({ text: 'changed' }));
    fireEvent.click(screen.getByRole('link', { name: 'Leave draft' }));
    await waitFor(() => expect(section.readSnapshot().state).toBe('saving'));
    fireEvent.click(within(screen.getByRole('dialog')).getByLabelText(translate(uiMessages, 'en', 'close')));

    try {
      act(() => setClientLocale('zh'));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await act(async () => finishSave({ revision: 2, changed: true }));
      expect(section.readSnapshot().state).toBe('clean');
    } finally {
      act(() => setClientLocale('en'));
    }
  });
});

describe('DraftEditorProvider held traversals', () => {
  it('saves before a Back navigation and reports a replay the browser refuses', async () => {
    const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    setWorkshopClientRemoteReporter(reporter);
    // The reporter also records the failure in the page console.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const refused = new DOMException('The destination entry is gone.', 'InvalidStateError');
    const navigation = Object.assign(new EventTarget(), {
      traverseTo: vi.fn(() => {
        const committed = Promise.reject(refused);
        return { committed, finished: committed };
      }),
    });
    Object.defineProperty(window, 'navigation', { configurable: true, value: navigation });
    try {
      let section!: DraftSectionController<Value>;
      function TraversalProbe() {
        section = useDraftSection('basic', { revision: 1, value: { text: 'basic' } }, sectionAdapter('basic'));
        return null;
      }
      render(<LocaleProvider><ToastProvider>
        <DraftEditorProvider draftId="draft-traversal" revision={1}><TraversalProbe /></DraftEditorProvider>
      </ToastProvider></LocaleProvider>);
      act(() => section.update({ text: 'changed' }));

      const back = Object.assign(new Event('navigate', { cancelable: true }), {
        navigationType: 'traverse',
        canIntercept: true,
        destination: { sameDocument: true, key: 'previous-entry' },
        info: undefined,
      });
      act(() => { navigation.dispatchEvent(back); });

      expect(back.defaultPrevented).toBe(true);
      await waitFor(() => expect(reporter.reports.at(-1)?.failure).toMatchObject({
        subsystem: 'authoring',
        operation: 'replay_draft_navigation',
      }));
      expect(navigation.traverseTo).toHaveBeenCalledWith('previous-entry', expect.anything());
      expect(section.readSnapshot()).toMatchObject({ state: 'clean', value: { text: 'changed' } });
    } finally {
      Reflect.deleteProperty(window, 'navigation');
      consoleError.mockRestore();
    }
  });

  it('abandons a held Back navigation that another navigation supersedes, without a report', async () => {
    const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    setWorkshopClientRemoteReporter(reporter);
    // A report would also record the failure in the page console.
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    // Without the Navigation API the guard reads the session markers the tracker writes.
    const tracker = installWorkshopHistoryTracker(window);
    window.history.pushState({}, '', window.location.href);
    const here = tracker.current!;
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => {});
    const pendingMessage = translate(messages, 'en', 'drafteditorprovider.savingChangesNavigationWillContinueAutomatically');
    try {
      let section!: DraftSectionController<Value>;
      function TraversalProbe() {
        section = useDraftSection('basic', { revision: 1, value: { text: 'basic' } }, sectionAdapter('basic'));
        return null;
      }
      render(<LocaleProvider><ToastProvider>
        <DraftEditorProvider draftId="draft-superseded" revision={1}><TraversalProbe /></DraftEditorProvider>
      </ToastProvider></LocaleProvider>);
      act(() => section.update({ text: 'changed' }));

      act(() => {
        window.dispatchEvent(new PopStateEvent('popstate', {
          state: sessionStateAt({ ...here, position: here.position - 1 }),
        }));
      });
      // The guard holds the traversal and restores this entry before it saves.
      expect(go).toHaveBeenCalledWith(1);
      expect(await screen.findByText(pendingMessage)).toBeInTheDocument();

      // A second Back lands outside the tracked session, where the guard cannot redirect.
      act(() => { window.dispatchEvent(new PopStateEvent('popstate', { state: null })); });

      await waitFor(() => expect(screen.queryByText(pendingMessage)).not.toBeInTheDocument());
      expect(go).toHaveBeenCalledOnce();
      expect(consoleError).not.toHaveBeenCalled();
      expect(reporter.reports).toEqual([]);
    } finally {
      go.mockRestore();
      consoleError.mockRestore();
    }
  });
});

describe('DraftEditorProvider editor lifecycle', () => {
  it('refreshes the editor lifecycle owner when the window regains focus', async () => {
    const initial = editor();
    const { result } = renderLifecycle(initial);
    expect(result.current.editor.draft.displayName).toBe('当前标题');
    server.serve(editor({
      stage: 'rejected',
      draft: { ...initial.draft, displayName: '审核后的标题', frozen: true },
      permissions: { ...initial.permissions, ...lockedPermissions },
    }));

    window.dispatchEvent(new Event('focus'));

    await waitFor(() => expect(result.current.editor.stage).toBe('rejected'));
    expect(result.current.editor.draft).toMatchObject({ displayName: '审核后的标题', frozen: true });
    expect(server.reads).toEqual([`/workshop/api/drafts/${initial.draft.draftId}/editor`]);
  });

  describe('when an older editor refresh completes after a submission', () => {
    async function submitDuringSlowRefresh() {
      const initial = editor();
      server = createEditorServer(initial);
      vi.stubGlobal('fetch', server.fetch);
      const { registered, tools: activeTools } = installWebMcpHost();
      const { result } = renderHook(() => {
        const lifecycle = useDraftEditorLifecycle();
        useDraftWebMcpStructuralAnchor('release');
        return lifecycle;
      }, { wrapper: lifecycleWrapper(initial) });
      await registered('daoyuan.workshop.submit_draft');

      const releaseOldRefresh = server.hold();
      window.dispatchEvent(new Event('focus'));
      server.serve(editor({
        stage: 'awaiting_review',
        draft: { ...initial.draft, frozen: true },
        submission: {
          submissionId: submittedOutcome.submission.submissionId,
          version: submittedOutcome.submission.version,
          submittedAt: submittedOutcome.submission.submittedAt,
        },
        permissions: { ...initial.permissions, ...lockedPermissions },
      }));
      act(() => result.current.applyReleaseCommand({ command: 'submit_draft', outcome: submittedOutcome }));
      await waitFor(() => expect(activeTools.has('daoyuan.workshop.submit_draft')).toBe(false));
      await releaseOldRefresh();
      return { result, activeTools };
    }

    it('keeps the draft frozen awaiting review', async () => {
      const { result } = await submitDuringSlowRefresh();

      expect(result.current.editor.stage).toBe('awaiting_review');
      expect(result.current.editor.draft.frozen).toBe(true);
    });

    it('keeps the editing tools unregistered', async () => {
      const { activeTools } = await submitDuringSlowRefresh();

      expect(activeTools.has('daoyuan.workshop.submit_draft')).toBe(false);
      expect(activeTools.has('daoyuan.workshop.manage_entries')).toBe(false);
    });
  });

  // An agent reads a queued run with inspect_draft while the editor refreshes
  // around it. A gap in the tool list reads as a missing tool.
  describe.each(['release', 'basic'] as const)('WebMCP tools of the %s page after a queued validation', (page) => {
    const run: Extract<WorkshopAuthorValidationRunTransportV1, { status: 'queued' }> = {
      purpose: 'draft_gate',
      validationRunId: '01890f00-0000-7000-8000-000000000004',
      revision: 1,
      rulesetVersion: 'rules-v1',
      matchesDraftRevision: true,
      staleReasons: [],
      isStale: false,
      status: 'queued',
      canSubmit: false,
    };
    const pages = {
      release: function ReleasePage() {
        useDraftWebMcpStructuralAnchor('release');
        return null;
      },
      basic: function BasicPage() {
        useDraftWebMcpSectionPort({
          sectionId: 'basic', target: { kind: 'basic', label: 'Basic' }, valueSchema: workshopDraftWebMcpValueSchemas.basic, editable: true,
        });
        return null;
      },
    };

    async function queueValidation(options: InstallWebMcpHostOptions = {}) {
      const initial = editor();
      server = createEditorServer(initial);
      vi.stubGlobal('fetch', server.fetch);
      const host = installWebMcpHost(options);
      let lifecycle!: ReturnType<typeof useDraftEditorLifecycle>;
      function Draft({ shown }: Readonly<{ shown: keyof typeof pages }>) {
        lifecycle = useDraftEditorLifecycle();
        const Page = pages[shown];
        return <Page />;
      }
      const { rerender } = render(<Draft shown={page} />, { wrapper: lifecycleWrapper(initial) });
      await act(host.settled);
      const before = host.changes.length;
      act(() => lifecycle.applyReleaseCommand({ command: 'validate_draft', run }));
      const refresh = async (next: Editor) => {
        server.serve(next);
        window.dispatchEvent(new Event('focus'));
        await waitFor(() => expect(lifecycle.editor).toEqual(next));
      };
      return {
        host, initial, refresh,
        open: (shown: keyof typeof pages) => rerender(<Draft shown={shown} />),
        changes: () => host.changes.slice(before),
      };
    }

    it.each([
      ['at once', {}],
      ['late', { beforeRegister: () => new Promise((resolve) => { setTimeout(resolve); }) }],
    ])('stay as they are through an editor refresh when the host registers %s', async (_timing, options) => {
      const { changes, host, initial, refresh } = await queueValidation(options);

      await refresh(editor({ validation: { ...run, queuedAt: '2026-08-29T00:00:30+08:00' }, draft: { ...initial.draft, displayName: 'Refreshed' } }));
      await act(host.settled);

      expect(changes()).toEqual([]);
      await expect(host.tools.get('daoyuan.workshop.inspect_draft')!.execute({ view: 'validation' }))
        .resolves.toMatchObject({ ok: true, data: { validation: { validationRunId: run.validationRunId } } });
    });

    it('keep the read tools when another section opens', async () => {
      const { changes, host, open } = await queueValidation();

      open(page === 'basic' ? 'release' : 'basic');
      await act(host.settled);

      expect(changes().filter((change) => !change.endsWith('_current_section'))).toEqual([]);
    });

    it('lose every write in the commit that freezes the draft', async () => {
      const { changes, host, initial, refresh } = await queueValidation();

      await refresh(editor({
        stage: 'awaiting_review', draft: { ...initial.draft, frozen: true }, permissions: { ...initial.permissions, ...lockedPermissions },
      }));

      expect(changes()).toEqual(expect.arrayContaining(['-daoyuan.workshop.manage_entries', '-daoyuan.workshop.submit_draft']));
      expect(host.tools.has('daoyuan.workshop.inspect_draft')).toBe(true);
      expect(changes()).not.toContain('-daoyuan.workshop.inspect_draft');
    });
  });

  // One read per trigger burst is a load contract for the editor endpoint.
  it('shares simultaneous publication refreshes and shows their server result', async () => {
    const initial = editor({ stage: 'publishing', draft: { ...editor().draft, frozen: true } });
    const { result } = renderLifecycle(initial);
    server.serve(editor({ stage: 'published', draft: { ...initial.draft, frozen: true } }));

    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));

    await waitFor(() => expect(result.current.editor.stage).toBe('published'));
    expect(server.reads).toHaveLength(1);
  });

  describe('approved-stage polling', () => {
    it('does not start another poll while a slow one is still pending', async () => {
      renderLifecycle(editor({ stage: 'approved' }));
      server.hold();

      await clock.advance('20 seconds');

      expect(server.reads).toHaveLength(1);
    });

    it('shows the published stage and stops polling once the stage is stable', async () => {
      const { result } = renderLifecycle(editor({ stage: 'approved' }));
      const releaseFirstPoll = server.hold();
      await clock.advance('5 seconds');
      server.serve(editor({ stage: 'published' }));
      await releaseFirstPoll();

      await clock.advance('15 seconds');

      expect(result.current.editor.stage).toBe('published');
      expect(server.reads).toHaveLength(2);
    });
  });
});

describe('DraftEditorProvider sections', () => {
  function renderSections() {
    return renderHook(() => ({
      basic: useDraftSection('basic', { revision: 1, value: { text: 'basic' } }, sectionAdapter('basic')),
      readme: useDraftSection('readme', { revision: 1, value: { text: 'readme' } }, sectionAdapter('readme')),
      revision: useDraftCoordinatorSelector((snapshot) => snapshot.revision),
    }), {
      wrapper: ({ children }) => <DraftEditorProvider draftId="draft-1" revision={1}>{children}</DraftEditorProvider>,
    });
  }

  it('keeps section values isolated while editing without advancing the saved revision', () => {
    const { result } = renderSections();

    act(() => result.current.basic.update({ text: 'basic-changed' }));

    expect(result.current.basic.snapshot.value.text).toBe('basic-changed');
    expect(result.current.readme.snapshot.value.text).toBe('readme');
    expect(result.current.revision).toBe(1);
  });

  it('keeps a captured render snapshot fixed while imperative reads stay current', () => {
    const { result } = renderSections();
    const captured = result.current.basic;

    act(() => captured.update({ text: 'changed' }));

    expect(captured.snapshot.value.text).toBe('basic');
    expect(captured.readSnapshot().value.text).toBe('changed');
    expect(result.current.basic.snapshot.value.text).toBe('changed');
  });
});
