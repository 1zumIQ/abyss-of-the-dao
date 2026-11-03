/** @vitest-environment jsdom */

import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  WorkshopAuthoringEditorReadModelV1,
  WorkshopAuthoringValidationFindingsPageV1,
  WorkshopAuthoringValidationReadModelV1,
} from '@daoyuan/editor/authoring/domain';
import { WorkshopDataError, WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import type { ValidationFindingV1 } from '@daoyuan/rules/findings';
import type { WorkshopAuthorValidationRunTransportV1 } from '@daoyuan/validation/domain';

import { WorkshopAuthoringApiError } from '../../api/request';
import { DraftMutationRequestError } from '../../failures';
import { AuthoringIssuesProvider } from '../AuthoringIssues';
import { DraftEditorShell } from '../DraftEditorShell';
import { DraftEditorProvider } from '../../state';
import { AutosaveStatus } from '../AutosaveStatus';
import { VersionSubmissionWorkspace } from './VersionSubmissionWorkspace';

const api = vi.hoisted(() => ({
  getEditorShell: vi.fn(),
  startValidation: vi.fn(),
  submitDraft: vi.fn(),
  createNextVersionDraft: vi.fn(),
  deleteUnpublishedPackage: vi.fn(),
  getDraftDiff: vi.fn(),
  getValidationRun: vi.fn(),
  getValidationFindings: vi.fn(),
}));

const navigation = vi.hoisted(() => ({
  prefetch: vi.fn(),
  push: vi.fn(),
}));

const polling = vi.hoisted(() => ({
  stopped: false,
  error: undefined as unknown,
}));

vi.mock('next/navigation', () => ({
  usePathname: () => '/workshop/drafts/01890d57-02d8-7cc1-98a1-123456789a00/release',
  useRouter: () => navigation,
}));

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...props }: {
    href: string;
    children: React.ReactNode;
    prefetch?: boolean;
  }) => <a href={href} {...props}>{children}</a>,
  useLinkStatus: () => ({ pending: false }),
}));

vi.mock('../../api/editor-shell', () => ({ getEditorShell: api.getEditorShell }));
vi.mock('../../api/release', () => ({
  getDraftDiff: api.getDraftDiff,
  getValidationRun: api.getValidationRun,
  startValidation: api.startValidation,
  submitDraft: api.submitDraft,
}));
vi.mock('../../api/packages', () => ({
  createNextVersionDraft: api.createNextVersionDraft,
  deleteUnpublishedPackage: api.deleteUnpublishedPackage,
}));
vi.mock('../../api/validation-findings', () => ({
  getValidationFindings: api.getValidationFindings,
}));
vi.mock('../data/release-data', () => ({
  useDraftDiffProjection: () => ({
    data: undefined,
    error: undefined,
    isLoading: false,
  }),
  useValidationRunPolling: () => ({
    data: undefined,
    ...polling,
    retry: vi.fn(),
  }),
}));

const draftId = '01890d57-02d8-7cc1-98a1-123456789a00';
const runId = '01890d57-02d8-7cc1-98a1-123456789a02';
const evidenceRunId = '01890d57-02d8-7cc1-98a1-123456789a03';
const submittedAt = '2026-07-19T10:00:00.000Z';

function readModelRun(
  overrides?: Partial<WorkshopAuthoringValidationReadModelV1>,
): WorkshopAuthoringValidationReadModelV1 {
  return {
    purpose: 'draft_gate',
    validationRunId: runId,
    revision: 7,
    rulesetVersion: 'workshop-v1',
    matchesDraftRevision: true,
    staleReasons: [],
    isStale: false,
    queuedAt: '2026-07-19T08:00:00.000Z',
    status: 'completed',
    startedAt: '2026-07-19T08:00:01.000Z',
    completedAt: '2026-07-19T08:00:02.000Z',
    summary: { errorCount: 0, warningCount: 0, infoCount: 0, gate: 'passed' },
    canSubmit: true,
    ...overrides,
  } as WorkshopAuthoringValidationReadModelV1;
}

function evidenceRun(): WorkshopAuthorValidationRunTransportV1 {
  return {
    purpose: 'submission_evidence',
    validationRunId: evidenceRunId,
    revision: 8,
    rulesetVersion: 'workshop-v1',
    matchesDraftRevision: true,
    staleReasons: [],
    isStale: false,
    status: 'completed',
    summary: { errorCount: 0, warningCount: 0, infoCount: 0, gate: 'passed' },
    canSubmit: false,
  };
}

function queuedTransportRun(): Extract<
  WorkshopAuthorValidationRunTransportV1,
  { status: 'queued' }
> {
  return {
    purpose: 'draft_gate',
    validationRunId: runId,
    revision: 7,
    rulesetVersion: 'workshop-v1',
    matchesDraftRevision: true,
    staleReasons: [],
    isStale: false,
    status: 'queued',
    canSubmit: false,
  };
}

function queuedReadModelRun(): WorkshopAuthoringValidationReadModelV1 {
  return {
    ...queuedTransportRun(),
    queuedAt: '2026-07-19T08:00:00.000Z',
  };
}

function editorModel(
  overrides: Partial<WorkshopAuthoringEditorReadModelV1> = {},
): WorkshopAuthoringEditorReadModelV1 {
  return {
    package: {
      packageRecordId: '01890d57-02d8-7cc1-98a1-123456789a01',
      packageId: 'pkg-test-mod',
      packageType: 'mod',
      slug: 'test-mod',
      removedAt: null,
    },
    stage: 'draft',
    draft: {
      draftId,
      revision: 7,
      displayName: '测试作品',
      frozen: false,
      updatedAt: '2026-07-19T09:00:00.000Z',
    },
    contentSummary: {
      dependencyCount: 0,
      conflictCount: 0,
      entryCount: 2,
      assetCount: 1,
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
      canCreateNextVersion: true,
      canViewPrivateAssets: true,
    },
    ...overrides,
  };
}

function finding(message: string): ValidationFindingV1 {
  return {
    source: 'validation',
    ruleId: 'submission.schema',
    ruleVersion: '1',
    code: 'submission_schema_invalid',
    severity: 'error',
    message,
    locator: {
      area: 'package',
      target: { kind: 'package' },
      pointer: '/summary',
    },
    relatedLocators: [],
  };
}

function findingsPage(
  findings: ValidationFindingV1[],
): WorkshopAuthoringValidationFindingsPageV1 {
  return {
    validationRunId: runId,
    findings,
    total: findings.length,
    nextOffset: null,
  };
}

function renderWorkspace(editor: WorkshopAuthoringEditorReadModelV1 = editorModel()) {
  if (api.getEditorShell.getMockImplementation() === undefined) {
    api.getEditorShell.mockResolvedValue(editor);
  }
  return render(
    <WorkshopDataProvider>
      <DraftEditorProvider
        draftId={draftId}
        editor={editor}
        revision={editor.draft.revision}
      >
        <AutosaveStatus />
        <AuthoringIssuesProvider editor={editor}>
          <VersionSubmissionWorkspace editor={editor} />
        </AuthoringIssuesProvider>
      </DraftEditorProvider>
    </WorkshopDataProvider>,
  );
}

function renderWorkspaceInShell(
  editor: WorkshopAuthoringEditorReadModelV1 = editorModel(),
) {
  return render(
    <WorkshopDataProvider>
      <DraftEditorShell editor={editor}>
        <VersionSubmissionWorkspace editor={editor} />
      </DraftEditorShell>
    </WorkshopDataProvider>,
  );
}

function deferred<Value>() {
  let resolve!: (value: Value | PromiseLike<Value>) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

beforeEach(() => {
  polling.stopped = false;
  polling.error = undefined;
  navigation.prefetch.mockReset();
  navigation.push.mockReset();
  api.getEditorShell.mockReset();
  api.startValidation.mockReset();
  api.submitDraft.mockReset();
  api.createNextVersionDraft.mockReset();
  api.deleteUnpublishedPackage.mockReset();
});

afterEach(() => vi.unstubAllGlobals());

describe('VersionSubmissionWorkspace release controls', () => {
  it('presents publication failures through localized safe copy, not the stored safeMessage', () => {
    const model = editorModel({
      publication: {
        releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a05',
        version: '1.2.0',
        status: 'failed',
        failure: {
          code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
          classification: 'infrastructure',
          retryable: true,
          safeMessage: 'PRIVATE_PROVIDER_MARKER',
        },
        createdAt: submittedAt,
        updatedAt: submittedAt,
      },
    });
    renderWorkspaceInShell(model);

    expect(screen.getByRole('alert')).toHaveTextContent('Publication service is temporarily unavailable');
    expect(screen.getByRole('alert')).not.toHaveTextContent('PRIVATE_PROVIDER_MARKER');
  });

  it('shows the published stage when the editor lifecycle poll completes publication', async () => {
    vi.useFakeTimers();
    try {
      const initial = editorModel({
        stage: 'publishing',
        draft: { ...editorModel().draft, frozen: true },
        submission: {
          submissionId: '01890d57-02d8-7cc1-98a1-123456789a04',
          version: '1.2.0',
          submittedAt,
        },
        publication: {
          releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a05',
          version: '1.2.0',
          status: 'running',
          failure: null,
          createdAt: submittedAt,
          updatedAt: submittedAt,
        },
        permissions: {
          ...editorModel().permissions,
          canEdit: false,
          canValidate: false,
          canSubmit: false,
          canDeletePackage: false,
          canCreateNextVersion: false,
        },
      });
      api.getEditorShell.mockResolvedValue({
        ...initial,
        stage: 'published',
        publication: { ...initial.publication!, status: 'succeeded' },
      });
      renderWorkspaceInShell(initial);

      expect(screen.getByRole('list', { name: "Publication progress: Publishing" })).toBeVisible();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });
      expect(screen.getByRole('list', { name: "Publication progress: Published" })).toBeVisible();
      expect(screen.queryByRole('list', { name: "Publication progress: Publishing" })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens a published package as an edit outside dangerous operations and restores the action', async () => {
    const nextDraftId = '01890d57-02d8-7cc1-98a1-123456789a05';
    const created = deferred<{ draftId: string }>();
    api.createNextVersionDraft.mockReturnValue(created.promise);
    renderWorkspace(editorModel({
      permissions: {
        ...editorModel().permissions,
        canDeletePackage: false,
        canCreateNextVersion: true,
      },
    }));

    const packageActions = screen.getByRole('region', { name: "Work actions" });
    expect(packageActions).toContainElement(
      screen.getByRole('button', { name: "Edit" }),
    );
    expect(screen.queryByRole('region', { name: "Dangerous actions" }))
      .not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Edit" }));
    expect(screen.getByRole('button', { name: "Opening…" })).toBeDisabled();
    expect(api.createNextVersionDraft).toHaveBeenCalledWith(
      '01890d57-02d8-7cc1-98a1-123456789a01',
      expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u,
      ),
    );

    created.resolve({ draftId: nextDraftId });

    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledWith(
        `/workshop/drafts/${nextDraftId}/basic`,
      );
    });
    expect(screen.getByRole('button', { name: "Edit" })).toBeEnabled();
  });

  it('requires a current passing validation before submission', () => {
    renderWorkspace();

    expect(screen.getByRole('button', { name: "Start validation" })).toBeEnabled();
    expect(screen.getByRole('button', { name: "Submit for review" })).toBeDisabled();
    expect(screen.getByText(/Validate first/ui)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Delete work" })).toBeEnabled();
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it('keeps the new validation after a slower pre-mutation focus refresh completes', async () => {
    const initial = editorModel();
    const focusRefresh = deferred<WorkshopAuthoringEditorReadModelV1>();
    const editorReload = deferred<WorkshopAuthoringEditorReadModelV1>();
    api.startValidation.mockResolvedValue(queuedTransportRun());
    api.getEditorShell
      .mockReturnValueOnce(focusRefresh.promise)
      .mockReturnValue(editorReload.promise);
    renderWorkspaceInShell(initial);

    window.dispatchEvent(new Event('focus'));
    fireEvent.click(screen.getByRole('button', { name: "Start validation" }));

    expect(screen.getByRole('button', { name: /Start validation|Retry start/ui })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Start validation|Retry start/ui })).toHaveAttribute('aria-busy', 'true');

    await act(async () => {
      editorReload.resolve(editorModel({ validation: queuedReadModelRun() }));
      await editorReload.promise;
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: "Retry start" })).toBeEnabled();
    });
    await act(async () => {
      focusRefresh.resolve(initial);
      await focusRefresh.promise;
    });
    expect(screen.getByText("Queued")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Retry start" })).toBeEnabled();
    expect(screen.getByRole('button', { name: "Submit for review" })).toBeDisabled();
  });

  it('keeps package deletion behind confirmation and disables it while pending', async () => {
    const deletion = deferred<void>();
    api.deleteUnpublishedPackage.mockReturnValue(deletion.promise);
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: "Delete work" }));
    const dialog = screen.getByRole('dialog', { name: "Delete work" });
    fireEvent.click(within(dialog).getByRole('button', { name: "Permanently delete" }));

    expect(api.deleteUnpublishedPackage).toHaveBeenCalledWith(
      '01890d57-02d8-7cc1-98a1-123456789a01',
    );
    expect(within(dialog).getByRole('button', { name: "Deleting…" })).toBeDisabled();

    deletion.resolve();
    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledWith('/workshop/dashboard');
    });
  });

  it('disables the release actions while the draft is frozen', () => {
    renderWorkspace(editorModel({
      stage: 'awaiting_review',
      draft: {
        draftId,
        revision: 8,
        displayName: '测试作品',
        frozen: true,
        updatedAt: '2026-07-19T10:01:00.000Z',
      },
      submission: {
        submissionId: '01890d57-02d8-7cc1-98a1-123456789a04',
        version: '1.2.0',
        submittedAt,
      },
    }));

    expect(screen.getByRole('button', { name: "Start validation" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Submit for review" })).toBeDisabled();
  });

  it('freezes the release actions and reports the outcome after submitting', async () => {
    api.submitDraft.mockResolvedValue({
      outcome: 'submitted',
      submission: {
        submissionId: '01890d57-02d8-7cc1-98a1-123456789a04',
        version: '1.2.0',
        workItemStatus: 'awaiting_review',
        submittedAt,
        changed: true,
      },
      validation: evidenceRun(),
    });
    api.getEditorShell.mockResolvedValue(editorModel({
      draft: {
        draftId,
        revision: 8,
        displayName: '测试作品',
        frozen: true,
        updatedAt: '2026-07-19T10:01:00.000Z',
      },
      stage: 'awaiting_review',
      validation: null,
      submission: {
        submissionId: '01890d57-02d8-7cc1-98a1-123456789a04',
        version: '1.2.0',
        submittedAt,
      },
      rejection: null,
      publication: null,
      permissions: {
        ...editorModel().permissions,
        canEdit: false,
        canValidate: false,
        canSubmit: false,
      },
    }));
    api.getValidationFindings.mockResolvedValue({
      validationRunId: evidenceRunId,
      findings: [],
      total: 0,
      nextOffset: null,
    });

    renderWorkspace(editorModel({ validation: readModelRun() }));

    fireEvent.click(screen.getByRole('button', { name: "Submit for review" }));

    const notice = await screen.findByRole('status', { name: "Publication actions" });
    expect(notice).toHaveTextContent(/Submitted for review/ui);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: "Start validation" })).toBeDisabled();
      expect(screen.getByRole('button', { name: "Submit for review" })).toBeDisabled();
    });
    expect(screen.getByText("Passed validation at submission")).toBeInTheDocument();
  });


  it.each([
    ["Start validation", 'startValidation', 'validate_draft'],
    ["Submit for review", 'submitDraft', 'submit_draft'],
  ] as const)('preserves recoverable admission diagnostics for %s', async (label, clientOperation, operation) => {
    const code = 'VALIDATION_RATE_LIMITED';
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    api[clientOperation].mockRejectedValue(new WorkshopAuthoringApiError(
      429, code, 'private admission detail', failureId, 60_000,
    ));
    renderWorkspace(editorModel({ validation: readModelRun() }));
    fireEvent.click(screen.getByRole('button', { name: label }));
    await screen.findByRole('alert', { name: "Publication actions" });
    expect(screen.getByRole('button', { name: label })).toBeEnabled();
    expect(screen.queryByText('private admission detail')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "View Publication actions error" }));
    fireEvent.click(screen.getByText("Diagnostics", { exact: true }));
    expect(screen.getByText(new RegExp(failureId, 'u'))).toHaveTextContent(code);
    expect(screen.getByText(new RegExp(failureId, 'u'))).toHaveTextContent(`Operation：${operation}`);
    expect(screen.getByRole('button', { name: "Copy diagnostics" })).toBeEnabled();
  });

  it.each([
    ["Submit for review", 'submitDraft'],
    ["Start validation", 'startValidation'],
  ] as const)('gives integrity guidance for %s without blaming images or discarding input', async (label, operation) => {
    api[operation].mockRejectedValue(new WorkshopAuthoringApiError(
      422, 'SOURCE_BINDING_INVALID', 'private materialized draft integrity detail',
      '01890d57-02d8-7cc1-98a1-123456789aff',
    ));
    renderWorkspace(editorModel({ validation: readModelRun() }));
    fireEvent.click(screen.getByRole('button', { name: label }));
    const message = await screen.findByText(/Could not complete this action/ui);
    expect(message).not.toHaveTextContent(/could not confirm|unconfirmed/ui);
    expect(message).toHaveTextContent(/Keep your unsaved changes.*try again later/i);
    expect(screen.getByRole('button', { name: label })).toBeEnabled();
    expect(screen.queryByText('private materialized draft integrity detail')).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: "View Publication actions error" }));
    });
    expect(screen.getByText(/01890d57-02d8-7cc1-98a1-123456789aff/u)).toBeInTheDocument();
    await act(async () => {
      fireEvent.keyDown(screen.getByRole('button', { name: "View Publication actions error" }), { key: 'Escape' });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: label }));
    });
    await waitFor(() => {
      expect(api[operation]).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('alert', { name: "Publication actions" })).toHaveTextContent(/Could not complete this action/ui);
      expect(screen.getByRole('button', { name: label })).toBeEnabled();
    });
  });

  it.each([
    ['Start validation', 'startValidation', 'validate_draft'],
    ['Submit for review', 'submitDraft', 'submit_draft'],
  ] as const)('preserves the original 503 diagnostics when %s cannot confirm the outcome', async (label, clientOperation, operation) => {
    const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
    const editor = editorModel({ validation: readModelRun() });
    api[clientOperation].mockRejectedValue(new DraftMutationRequestError(
      'private mutation detail', true, failureId, 'SERVICE_UNAVAILABLE',
    ));
    if (clientOperation === 'startValidation') {
      api.getEditorShell.mockResolvedValue(editorModel({
        draft: { ...editor.draft, revision: 8 },
        validation: queuedReadModelRun(),
      }));
    } else {
      api.getEditorShell.mockRejectedValue(new WorkshopDataError(
        'network', 'private recovery detail',
      ));
    }
    renderWorkspace(editor);

    fireEvent.click(screen.getByRole('button', { name: label }));
    fireEvent.click(await screen.findByRole('button', { name: 'View save failure details' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Diagnostics', { exact: true }));
    const globalDiagnostic = within(screen.getByRole('dialog')).getByText(new RegExp(failureId, 'u'));
    expect(globalDiagnostic).toBeVisible();
    expect(globalDiagnostic).toHaveTextContent(`Operation：${operation}`);
    expect(globalDiagnostic).toHaveTextContent('SERVICE_UNAVAILABLE');
    fireEvent.click(screen.getByRole('button', { name: 'Return to draft' }));
    fireEvent.click(screen.getByRole('button', { name: 'View Publication actions error' }));
    fireEvent.click(screen.getByText('Diagnostics', { exact: true }));
    const localDiagnostic = screen.getByText(new RegExp(failureId, 'u'));
    expect(localDiagnostic).toBeVisible();
    expect(localDiagnostic).toHaveTextContent(`Operation：${operation}`);
    expect(localDiagnostic).toHaveTextContent('SERVICE_UNAVAILABLE');
    expect(screen.queryByText('private mutation detail')).not.toBeInTheDocument();
    expect(screen.queryByText('private recovery detail')).not.toBeInTheDocument();
  });

  it('shows reload diagnostics and applied changes guidance after validation was accepted', async () => {
    const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
    api.startValidation.mockResolvedValue({ ...queuedTransportRun(), revision: 8 });
    const actual = await vi.importActual<typeof import('../../api/editor-shell')>('../../api/editor-shell');
    api.getEditorShell.mockImplementation(actual.getEditorShell);
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockImplementation(async () => Response.json({
      schemaVersion: 1,
      data: { code: 'SERVICE_UNAVAILABLE', message: 'private read detail' },
    }, { status: 503, headers: { 'X-Workshop-Failure-Id': failureId } })));
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: "Start validation" }));
    fireEvent.click(await screen.findByRole('button', { name: "View save failure details" }));

    const diagnostic = await screen.findByText(new RegExp(failureId, 'u'));
    expect(diagnostic).toHaveTextContent('SERVICE_UNAVAILABLE');
    expect(diagnostic).toHaveTextContent('Operation：validate_draft');
    expect(screen.getByRole('dialog')).toHaveTextContent(/Changes applied.*Reload/ui);
    expect(screen.queryByText('private read detail')).not.toBeInTheDocument();
    expect(api.startValidation).toHaveBeenCalledTimes(1);
  });

  it('exposes stopped polling diagnostics with the read operation and safe failure details', async () => {
    const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
    polling.stopped = true;
    polling.error = new WorkshopDataError('http', 'private polling detail', 503, 'SERVICE_UNAVAILABLE', null, failureId);
    renderWorkspace(editorModel({ validation: queuedReadModelRun() }));

    const diagnostic = screen.getByText(new RegExp(failureId, 'u'));
    expect(diagnostic).toHaveTextContent('SERVICE_UNAVAILABLE');
    expect(diagnostic).toHaveTextContent('Operation：read_validation_run');
    expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
    expect(screen.queryByText('private polling detail')).not.toBeInTheDocument();
  });

  it('reports a failed submission with an error tone in the notice slot', async () => {
    api.submitDraft.mockResolvedValue({
      outcome: 'validation_failed',
      validation: {
        purpose: 'draft_gate',
        validationRunId: runId,
        revision: 7,
        rulesetVersion: 'workshop-v1',
        matchesDraftRevision: true,
        staleReasons: [],
        isStale: false,
        status: 'failed',
        failure: {
          code: 'rule_execution_failed',
          message: '校验服务无法完成本次检查。',
          retryable: true,
        },
        canSubmit: false,
      },
    });
    api.getEditorShell.mockResolvedValue(editorModel({
      draft: {
        draftId,
        revision: 7,
        displayName: '测试作品',
        frozen: false,
        updatedAt: '2026-07-19T09:00:00.000Z',
      },
      stage: 'draft',
      validation: null,
      submission: null,
      rejection: null,
      publication: null,
    }));

    renderWorkspace(editorModel({ validation: readModelRun() }));

    fireEvent.click(screen.getByRole('button', { name: "Submit for review" }));

    const notice = await screen.findByText(/Nothing was submitted for review/ui);
    expect(notice).toHaveAttribute('role', 'alert');
    expect(screen.getByRole('button', { name: "Submit for review" })).toBeDisabled();
    expect(notice).toHaveTextContent(/validation again/i);
  });

  it('does not announce an empty operation result by default', () => {
    renderWorkspace();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('reuses the author validation command for an explicit queued start retry', async () => {
    api.startValidation.mockResolvedValue({
      purpose: 'draft_gate',
      validationRunId: runId,
      revision: 7,
      rulesetVersion: 'workshop-v1',
      matchesDraftRevision: true,
      staleReasons: [],
      isStale: false,
      status: 'queued',
      canSubmit: false,
    });
    renderWorkspace(editorModel({
      validation: readModelRun({ status: 'queued', canSubmit: false }),
    }));

    const retry = screen.getByRole('button', { name: "Retry start" });
    expect(retry).toBeEnabled();
    expect(screen.getByRole('button', { name: "Submit for review" })).toBeDisabled();
    fireEvent.click(retry);

    await waitFor(() => {
      expect(api.startValidation).toHaveBeenCalledWith(draftId, 7);
    });
    expect(api.startValidation).toHaveBeenCalledOnce();
    expect(api.submitDraft).not.toHaveBeenCalled();
  });

  it('locks both release actions while a validation run is running', () => {
    renderWorkspace(editorModel({
      validation: readModelRun({ status: 'running', canSubmit: false }),
    }));

    expect(screen.getByRole('button', { name: "Start validation" })).toBeDisabled();
    expect(screen.getByRole('button', { name: "Submit for review" })).toBeDisabled();
  });

  it('re-enables the release actions once the run completes without submitting', async () => {
    api.getValidationFindings.mockResolvedValue(findingsPage([]));
    renderWorkspace(editorModel({ validation: readModelRun() }));

    expect(await screen.findByText("Validation passed")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Start validation" })).toBeEnabled();
    expect(screen.getByRole('button', { name: "Submit for review" })).toBeEnabled();
  });

  it('shows the findings error when loading fails', async () => {
    api.getValidationFindings.mockRejectedValue(new Error('network down'));
    renderWorkspace(editorModel({ validation: readModelRun() }));

    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.queryByText('network down')).not.toBeInTheDocument();
  });

  it('lists findings from a completed report', async () => {
    api.getValidationFindings.mockResolvedValue(findingsPage([finding('Private original validation diagnostic')]));
    renderWorkspace(editorModel({ validation: readModelRun() }));

    expect(await screen.findByText(/Enter a work description.*length limit/u)).toBeInTheDocument();
    expect(screen.queryByText('Private original validation diagnostic')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Go to/i })).toBeInTheDocument();
  });
});
