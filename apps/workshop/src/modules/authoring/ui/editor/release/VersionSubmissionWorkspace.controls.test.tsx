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
} from '@/modules/authoring/domain';
import { WorkshopDataProvider } from '@/modules/client-data';
import type { ValidationFindingV1 } from '@/modules/content/domain';
import type { WorkshopAuthorValidationRunTransportV1 } from '@/modules/validation/domain';

import { WorkshopAuthoringApiError } from '../../api/request';
import { AuthoringIssuesProvider } from '../AuthoringIssues';
import { DraftEditorShell } from '../DraftEditorShell';
import { DraftEditorProvider, useDraftCoordinator, type DraftMutationCoordinator } from '../../state';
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
    stopped: false,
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
    ruleId: 'test-rule',
    ruleVersion: '1',
    code: 'test_finding',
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

      expect(screen.getByRole('list', { name: '发布进度：正在发布' })).toBeVisible();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });
      expect(screen.getByRole('list', { name: '发布进度：已发布' })).toBeVisible();
      expect(screen.queryByRole('list', { name: '发布进度：正在发布' })).not.toBeInTheDocument();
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

    const packageActions = screen.getByRole('region', { name: '作品操作' });
    expect(packageActions).toHaveTextContent('正式版本保持只读');
    expect(packageActions).toContainElement(
      screen.getByRole('button', { name: '编辑' }),
    );
    expect(screen.queryByRole('region', { name: '危险操作' }))
      .not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    expect(screen.getByRole('button', { name: '正在打开…' })).toBeDisabled();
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
    expect(screen.getByRole('button', { name: '编辑' })).toBeEnabled();
  });

  it('requires a current passing validation before submission', () => {
    renderWorkspace();

    expect(screen.getByRole('button', { name: '开始校验' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '提交审核' })).toBeDisabled();
    expect(screen.getByText(/先运行完整校验/u)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '删除作品' })).toBeEnabled();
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
    fireEvent.click(screen.getByRole('button', { name: '开始校验' }));

    expect(screen.getByRole('button', { name: /开始校验|重试启动/u })).toBeDisabled();
    expect(screen.getByRole('button', { name: /开始校验|重试启动/u })).toHaveAttribute('aria-busy', 'true');

    await act(async () => {
      editorReload.resolve(editorModel({ validation: queuedReadModelRun() }));
      await editorReload.promise;
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '重试启动' })).toBeEnabled();
    });
    await act(async () => {
      focusRefresh.resolve(initial);
      await focusRefresh.promise;
    });
    expect(screen.getByText('已排队')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试启动' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '提交审核' })).toBeDisabled();
  });

  it('keeps package deletion behind confirmation and disables it while pending', async () => {
    const deletion = deferred<void>();
    api.deleteUnpublishedPackage.mockReturnValue(deletion.promise);
    renderWorkspace();

    fireEvent.click(screen.getByRole('button', { name: '删除作品' }));
    const dialog = screen.getByRole('dialog', { name: '删除作品' });
    fireEvent.click(within(dialog).getByRole('button', { name: '永久删除' }));

    expect(api.deleteUnpublishedPackage).toHaveBeenCalledWith(
      '01890d57-02d8-7cc1-98a1-123456789a01',
    );
    expect(within(dialog).getByRole('button', { name: '正在删除…' })).toBeDisabled();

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

    expect(screen.getByRole('button', { name: '开始校验' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '提交审核' })).toBeDisabled();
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

    fireEvent.click(screen.getByRole('button', { name: '提交审核' }));

    const notice = await screen.findByText('已提交审核；当前草稿已冻结为只读。');
    expect(notice).toHaveAttribute('role', 'status');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '开始校验' })).toBeDisabled();
      expect(screen.getByRole('button', { name: '提交审核' })).toBeDisabled();
    });
    expect(screen.getByText('提交时校验通过')).toBeInTheDocument();
  });


  describe.each([
    ['开始校验', 'startValidation'],
    ['提交审核', 'submitDraft'],
  ] as const)('%s admission feedback', (label, clientOperation) => {
    it.each([
      ['VALIDATION_RATE_LIMITED', 429, 60_000, '校验请求过于频繁'],
      ['VALIDATION_CAPACITY_EXCEEDED', 429, 60_000, '校验任务正在排队或运行'],
      ['VALIDATION_SNAPSHOT_QUOTA_EXCEEDED', 409, null, '校验额度不足'],
    ] as const)('presents %s without losing the diagnostic reference or editable state', async (code, status, retryAfterMilliseconds, guidance) => {
      const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
      api[clientOperation].mockRejectedValue(new WorkshopAuthoringApiError(
        status, code, 'private admission detail', failureId, retryAfterMilliseconds,
      ));
      renderWorkspace(editorModel({ validation: readModelRun() }));
      fireEvent.click(screen.getByRole('button', { name: label }));
      const message = await screen.findByText(new RegExp(guidance, 'u'));
      expect(screen.queryByText(/操作结果尚未确认|服务器状态已经变化/u)).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: label })).toBeEnabled();
      expect(screen.queryByText('private admission detail')).not.toBeInTheDocument();
      if (code === 'VALIDATION_SNAPSHOT_QUOTA_EXCEEDED') {
        expect(message).not.toHaveTextContent(/稍后|等待|频繁/u);
        expect(message).toHaveTextContent(/缩减|提交|删除/u);
        expect(message).toHaveTextContent('复制诊断信息');
      }
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: '查看发布操作错误' }));
      });
      fireEvent.click(screen.getByText('诊断信息', { exact: true }));
      expect(screen.getByText(new RegExp(failureId, 'u'))).toHaveTextContent(code);
      expect(screen.getByRole('button', { name: '复制诊断信息' })).toBeEnabled();
      await act(async () => {
        fireEvent.keyDown(screen.getByRole('button', { name: '复制诊断信息' }), { key: 'Escape' });
      });
    });
  });

  it.each([
    ['提交审核', 'submitDraft'],
    ['开始校验', 'startValidation'],
  ] as const)('gives integrity guidance for %s without blaming images or discarding input', async (label, operation) => {
    api[operation].mockRejectedValue(new WorkshopAuthoringApiError(
      422, 'SOURCE_BINDING_INVALID', 'private materialized draft integrity detail',
      '01890d57-02d8-7cc1-98a1-123456789aff',
    ));
    renderWorkspace(editorModel({ validation: readModelRun() }));
    fireEvent.click(screen.getByRole('button', { name: label }));
    const message = await screen.findByText(/无法确认草稿内容及引用资源是否完整/u);
    expect(message).toHaveTextContent(/本次操作未完成/u);
    expect(message).toHaveTextContent(/保留当前输入.*稍后重试/u);
    expect(message).toHaveTextContent(/复制诊断信息反馈/u);
    expect(message).not.toHaveTextContent(/图片|重新读取/u);
    expect(screen.getByRole('button', { name: label })).toBeEnabled();
    expect(screen.queryByText(/操作结果尚未确认/u)).not.toBeInTheDocument();
    expect(screen.queryByText('private materialized draft integrity detail')).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '查看发布操作错误' }));
    });
    expect(screen.getByText(/01890d57-02d8-7cc1-98a1-123456789aff/u)).toBeInTheDocument();
    await act(async () => {
      fireEvent.keyDown(screen.getByRole('button', { name: '查看发布操作错误' }), { key: 'Escape' });
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: label }));
    });
    await waitFor(() => {
      expect(api[operation]).toHaveBeenCalledTimes(2);
      expect(screen.getByRole('alert', { name: '发布操作' })).toHaveTextContent(/无法确认草稿内容及引用资源是否完整/u);
      expect(screen.getByRole('button', { name: label })).toBeEnabled();
    });
  });

  it('shows the same reload failure ID as the coordinator after validation was accepted', async () => {
    const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
    api.startValidation.mockResolvedValue({ ...queuedTransportRun(), revision: 8 });
    const actual = await vi.importActual<typeof import('../../api/editor-shell')>('../../api/editor-shell');
    api.getEditorShell.mockImplementation(actual.getEditorShell);
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockImplementation(async () => Response.json({
      schemaVersion: 1,
      data: { code: 'SERVICE_UNAVAILABLE', message: 'private read detail' },
    }, { status: 503, headers: { 'X-Workshop-Failure-Id': failureId } })));
    let coordinator!: DraftMutationCoordinator;
    function CoordinatorProbe() {
      coordinator = useDraftCoordinator();
      return null;
    }
    const editor = editorModel();
    render(
      <WorkshopDataProvider>
        <DraftEditorProvider draftId={draftId} editor={editor} revision={editor.draft.revision}>
          <CoordinatorProbe />
          <AutosaveStatus />
          <AuthoringIssuesProvider editor={editor}>
            <VersionSubmissionWorkspace editor={editor} />
          </AuthoringIssuesProvider>
        </DraftEditorProvider>
      </WorkshopDataProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '开始校验' }));
    fireEvent.click(await screen.findByRole('button', { name: '查看保存失败详情' }));

    const diagnostic = await screen.findByText(new RegExp(failureId, 'u'));
    expect(diagnostic).toHaveTextContent('SERVICE_UNAVAILABLE');
    expect(screen.getByRole('dialog')).toHaveTextContent(/操作已经完成.*无法刷新.*服务暂时不可用/u);
    expect(screen.getByRole('dialog')).not.toHaveTextContent(/操作未完成|操作结果尚未确认/u);
    expect(screen.queryByText('private read detail')).not.toBeInTheDocument();
    expect(coordinator.getSnapshot()).toMatchObject({ revision: 8, blocked: true });
    expect(coordinator.read('release')).toMatchObject({ failureId, code: 'SERVICE_UNAVAILABLE' });
    expect(api.startValidation).toHaveBeenCalledTimes(1);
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

    fireEvent.click(screen.getByRole('button', { name: '提交审核' }));

    const notice = await screen.findByText(/本次未提交审核/u);
    expect(notice).toHaveAttribute('role', 'alert');
    expect(screen.getByRole('button', { name: '提交审核' })).toBeDisabled();
    expect(notice).toHaveTextContent('重新校验');
  });

  it('does not announce an empty operation result by default', () => {
    renderWorkspace();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders no findings section before a validation report exists', () => {
    renderWorkspace();

    expect(screen.queryByRole('button', { name: /载入更多问题/ })).not.toBeInTheDocument();
  });

  it('renders no findings section while a validation run is queued', () => {
    renderWorkspace(editorModel({
      validation: readModelRun({ status: 'queued', canSubmit: false }),
    }));

    expect(screen.getByText('已排队')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /载入更多问题/ })).not.toBeInTheDocument();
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

    const retry = screen.getByRole('button', { name: '重试启动' });
    expect(retry).toBeEnabled();
    expect(screen.getByRole('button', { name: '提交审核' })).toBeDisabled();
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

    expect(screen.getByRole('button', { name: '开始校验' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '提交审核' })).toBeDisabled();
  });

  it('re-enables the release actions once the run completes without submitting', async () => {
    api.getValidationFindings.mockResolvedValue(findingsPage([]));
    renderWorkspace(editorModel({ validation: readModelRun() }));

    expect(await screen.findByText('校验通过')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '开始校验' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '提交审核' })).toBeEnabled();
  });

  it('renders no findings section when a completed report has no issues', async () => {
    api.getValidationFindings.mockResolvedValue(findingsPage([]));
    renderWorkspace(editorModel({ validation: readModelRun() }));

    expect(await screen.findByText('校验通过')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /载入更多问题/ })).not.toBeInTheDocument();
  });

  it('shows the findings error when loading fails', async () => {
    api.getValidationFindings.mockRejectedValue(new Error('network down'));
    renderWorkspace(editorModel({ validation: readModelRun() }));

    expect(await screen.findByText('无法载入校验问题')).toBeInTheDocument();
  });

  it('lists findings from a completed report', async () => {
    api.getValidationFindings.mockResolvedValue(findingsPage([finding('条目内容与封面不符。')]));
    renderWorkspace(editorModel({ validation: readModelRun() }));

    expect(await screen.findByText('条目内容与封面不符。')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /前往/ })).toBeInTheDocument();
  });
});
