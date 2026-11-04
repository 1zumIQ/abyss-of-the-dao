// @vitest-environment jsdom

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { ToastProvider } from '@daoyuan/ui/toast';

import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain';
import type { WorkshopAuthorSubmitDraftOutcomeTransportV1 } from '@daoyuan/validation/domain';

import { useDraftWebMcpStructuralAnchor } from '../webmcp/DraftWebMcpProvider';
import {
  DraftEditorProvider,
  useDraftEditorLifecycle,
  useDraftCoordinatorSelector,
  useDraftSection,
} from './draft-editor-provider';
import type { DraftSectionAdapter } from './draft-mutation-coordinator';

type Value = Readonly<{ text: string }>;

const api = vi.hoisted(() => ({ getEditorShell: vi.fn() }));

vi.mock('../api/editor-shell', () => ({ getEditorShell: api.getEditorShell }));

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function editor(
  overrides: Partial<WorkshopAuthoringEditorReadModelV1> = {},
): WorkshopAuthoringEditorReadModelV1 {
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

function EditorLifecycleProbe() {
  const { editor: current } = useDraftEditorLifecycle();
  return <output>{current.stage}:{String(current.draft.frozen)}:{current.draft.displayName}</output>;
}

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

function LifecycleSubmitProbe() {
  const lifecycle = useDraftEditorLifecycle();
  useDraftWebMcpStructuralAnchor('release');
  return (
    <>
      <output>
        {lifecycle.editor.stage}:{String(lifecycle.editor.draft.frozen)}
      </output>
      <button type="button" onClick={() => lifecycle.applyReleaseCommand({ command: 'submit_draft', outcome: submittedOutcome })}>
        apply submission
      </button>
    </>
  );
}

type RegisteredTool = Readonly<{ name: string }>;

function installModelContext(activeTools: Map<string, RegisteredTool>) {
  Object.defineProperty(document, 'modelContext', {
    configurable: true,
    value: {
      async registerTool(
        tool: RegisteredTool,
        { signal }: Readonly<{ signal: AbortSignal }>,
      ) {
        activeTools.set(tool.name, tool);
        signal.addEventListener('abort', () => {
          if (activeTools.get(tool.name) === tool) activeTools.delete(tool.name);
        }, { once: true });
      },
    },
  });
}

const adapters: Readonly<Record<string, DraftSectionAdapter<Value>>> = {
  basic: {
    load: async () => ({ revision: 1, value: { text: 'basic' } }),
    save: async (_value, revision) => ({ revision: revision + 1, changed: true }),
  },
  readme: {
    load: async () => ({ revision: 1, value: { text: 'readme' } }),
    save: async (_value, revision) => ({ revision: revision + 1, changed: true }),
  },
};

function SectionProbe({ sectionId }: Readonly<{ sectionId: 'basic' | 'readme' }>) {
  const controller = useDraftSection(sectionId, {
    revision: 1,
    value: { text: sectionId },
  }, adapters[sectionId]!);
  return (
    <button type="button" onClick={() => controller.update({ text: `${sectionId}-changed` })}>
      {sectionId}:{controller.snapshot.value.text}
    </button>
  );
}

function CapturedSectionProbe() {
  const controller = useDraftSection('basic', {
    revision: 1,
    value: { text: 'basic' },
  }, adapters.basic!);
  const [completion, setCompletion] = useState('');
  return (
    <>
      <button type="button" onClick={async () => {
        controller.update({ text: 'changed' });
        await Promise.resolve();
        setCompletion(`${controller.snapshot.value.text}/${controller.readSnapshot().value.text}`);
      }}>
        Change captured section
      </button>
      <output aria-label="Current render value">{controller.snapshot.value.text}</output>
      <output aria-label="Async completion values">{completion}</output>
    </>
  );
}

function RevisionProbe() {
  const revision = useDraftCoordinatorSelector((snapshot) => snapshot.revision);
  return <output>revision:{revision}</output>;
}

describe('DraftEditorProvider section subscriptions', () => {
  beforeEach(() => {
    api.getEditorShell.mockReset();
  });

  afterEach(() => {
    Reflect.deleteProperty(document, 'modelContext');
  });

  it('keeps dismissed navigation-save progress quiet across language changes', async () => {
    const saved = deferred<{ revision: number; changed: boolean }>();
    const adapter = { ...adapters.basic!, save: () => saved.promise };
    function NavigationProbe() {
      const section = useDraftSection('basic', { revision: 1, value: { text: 'basic' } }, adapter);
      return <>
        <button type="button" onClick={() => section.update({ text: 'changed' })}>Change draft</button>
        <a href="/next" onClick={(event) => event.preventDefault()}>Leave draft</a>
        <output aria-label="Save state">{section.snapshot.state}</output>
      </>;
    }
    render(<LocaleProvider><ToastProvider>
      <DraftEditorProvider draftId="draft-navigation" revision={1}><NavigationProbe /></DraftEditorProvider>
    </ToastProvider></LocaleProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Change draft' }));
    fireEvent.click(screen.getByRole('link', { name: 'Leave draft' }));
    await waitFor(() => expect(screen.getByLabelText('Save state')).toHaveTextContent('saving'));
    fireEvent.click(within(screen.getByRole('dialog')).getByLabelText('Close'));
    try {
      act(() => setClientLocale('zh'));
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      await act(async () => saved.resolve({ revision: 2, changed: true }));
      expect(screen.getByLabelText('Save state')).toHaveTextContent('clean');
    } finally {
      act(() => setClientLocale('en'));
    }
  });

  it('refreshes the single editor lifecycle owner when the window regains focus', async () => {
    const initial = editor();
    api.getEditorShell.mockResolvedValue(editor({
      stage: 'rejected',
      draft: {
        ...initial.draft,
        displayName: '审核后的标题',
        frozen: true,
      },
      permissions: {
        ...initial.permissions,
        canEdit: false,
        canValidate: false,
        canSubmit: false,
      },
    }));
    render(
      <DraftEditorProvider
        draftId={initial.draft.draftId}
        editor={initial}
        revision={initial.draft.revision}
      >
        <EditorLifecycleProbe />
      </DraftEditorProvider>,
    );

    expect(screen.getByText('draft:false:当前标题')).toBeVisible();
    window.dispatchEvent(new Event('focus'));

    await waitFor(() => {
      expect(screen.getByText('rejected:true:审核后的标题')).toBeVisible();
    });
    expect(api.getEditorShell).toHaveBeenCalledWith(initial.draft.draftId);
  });

  it('keeps submission frozen when an older editor refresh completes last', async () => {
    const initial = editor();
    const oldRefresh = deferred<WorkshopAuthoringEditorReadModelV1>();
    const submittedRefresh = deferred<WorkshopAuthoringEditorReadModelV1>();
    api.getEditorShell
      .mockImplementationOnce(() => oldRefresh.promise)
      .mockImplementationOnce(() => submittedRefresh.promise);
    const activeTools = new Map<string, RegisteredTool>();
    installModelContext(activeTools);
    render(
      <DraftEditorProvider
        draftId={initial.draft.draftId}
        editor={initial}
        revision={initial.draft.revision}
      >
        <LifecycleSubmitProbe />
      </DraftEditorProvider>,
    );

    await act(async () => {
      await vi.dynamicImportSettled();
    });
    await waitFor(() => {
      expect(activeTools.has('daoyuan.workshop.submit_draft')).toBe(true);
      expect(activeTools.has('daoyuan.workshop.manage_entries')).toBe(true);
    });
    window.dispatchEvent(new Event('focus'));
    expect(api.getEditorShell).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'apply submission' }));
    expect(screen.getByText('awaiting_review:true')).toBeVisible();
    expect(api.getEditorShell).toHaveBeenCalledTimes(2);

    const authoritative = editor({
      stage: 'awaiting_review',
      draft: { ...initial.draft, frozen: true },
      submission: {
        submissionId: submittedOutcome.submission.submissionId,
        version: submittedOutcome.submission.version,
        submittedAt: submittedOutcome.submission.submittedAt,
      },
      permissions: {
        ...initial.permissions,
        canEdit: false,
        canValidate: false,
        canSubmit: false,
      },
    });
    await act(async () => {
      submittedRefresh.resolve(authoritative);
      await submittedRefresh.promise;
    });
    await waitFor(() => {
      expect(activeTools.has('daoyuan.workshop.submit_draft')).toBe(false);
      expect(activeTools.has('daoyuan.workshop.manage_entries')).toBe(false);
    });

    await act(async () => {
      oldRefresh.resolve(initial);
      await oldRefresh.promise;
      await Promise.resolve();
    });
    expect(screen.getByText('awaiting_review:true')).toBeVisible();
    expect(activeTools.has('daoyuan.workshop.submit_draft')).toBe(false);
    expect(activeTools.has('daoyuan.workshop.manage_entries')).toBe(false);
  });

  it('shares simultaneous publication refreshes and displays their server result', async () => {
    const initial = editor({
      stage: 'publishing',
      draft: { ...editor().draft, frozen: true },
    });
    const latest = deferred<WorkshopAuthoringEditorReadModelV1>();
    api.getEditorShell.mockImplementationOnce(() => latest.promise);
    render(
      <DraftEditorProvider
        draftId={initial.draft.draftId}
        editor={initial}
        revision={initial.draft.revision}
      >
        <EditorLifecycleProbe />
      </DraftEditorProvider>,
    );

    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new Event('online'));
    expect(api.getEditorShell).toHaveBeenCalledOnce();

    await act(async () => {
      latest.resolve(editor({
        stage: 'published',
        draft: { ...initial.draft, frozen: true },
      }));
      await latest.promise;
    });
    expect(screen.getByText('published:true:当前标题')).toBeVisible();
  });

  it('does not overlap slow approved-stage polls and stops after a stable stage', async () => {
    vi.useFakeTimers();
    try {
      const initial = editor({ stage: 'approved' });
      const firstPoll = deferred<WorkshopAuthoringEditorReadModelV1>();
      api.getEditorShell
        .mockImplementationOnce(() => firstPoll.promise)
        .mockResolvedValue(editor({ stage: 'published' }));
      render(
        <DraftEditorProvider
          draftId={initial.draft.draftId}
          editor={initial}
          revision={initial.draft.revision}
        >
          <EditorLifecycleProbe />
        </DraftEditorProvider>,
      );

      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000);
      });
      expect(api.getEditorShell).toHaveBeenCalledOnce();

      await act(async () => {
        firstPoll.resolve(initial);
        await firstPoll.promise;
        await vi.advanceTimersByTimeAsync(5_000);
      });
      expect(api.getEditorShell).toHaveBeenCalledTimes(2);
      expect(screen.getByText('published:false:当前标题')).toBeVisible();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(api.getEditorShell).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps section values isolated while editing without advancing the saved revision', () => {
    render(
      <DraftEditorProvider draftId="draft-1" revision={1}>
        <SectionProbe sectionId="basic" />
        <SectionProbe sectionId="readme" />
        <RevisionProbe />
      </DraftEditorProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'basic:basic' }));

    expect(screen.getByRole('button', { name: 'basic:basic-changed' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'readme:readme' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('revision:1');
  });

  it('keeps render snapshots fixed while imperative completion reads stay current', async () => {
    render(
      <DraftEditorProvider draftId="draft-1" revision={1}>
        <CapturedSectionProbe />
      </DraftEditorProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Change captured section' }));

    expect(screen.getByLabelText('Current render value')).toHaveTextContent('changed');
    await waitFor(() => expect(screen.getByLabelText('Async completion values')).toHaveTextContent('basic/changed'));
  });
});
