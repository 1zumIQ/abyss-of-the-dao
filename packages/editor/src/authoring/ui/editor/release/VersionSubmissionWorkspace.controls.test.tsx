/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { presentPublicationFailure } from '@daoyuan/publication/domain/failure-presentation';
import type { ValidationFindingV1 } from '@daoyuan/rules/findings';
import { presentFindingCode } from '@daoyuan/rules/findings/presentation';
import { uiMessages } from '@daoyuan/ui/messages';
import type {
  WorkshopAuthorSubmitDraftOutcomeTransportV1,
  WorkshopAuthorValidationRunTransportV1,
} from '@daoyuan/validation/domain';
import { WorkshopDataProvider } from '@daoyuan/workshop-client/data';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringEditorReadModelV1 } from '@daoyuan/editor/authoring/domain';

import { messages as dashboardMessages } from '../../dashboard/messages';
import { messages as authoringMessages } from '../../messages';
import { DraftEditorShell } from '../DraftEditorShell';
import { messages } from './messages';
import { VersionSubmissionWorkspace } from './VersionSubmissionWorkspace';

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

type Editor = WorkshopAuthoringEditorReadModelV1;
type EditorValidation = NonNullable<Editor['validation']>;
type Run = WorkshopAuthorValidationRunTransportV1;

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const authoring = (key: keyof typeof authoringMessages.en) =>
  translate(authoringMessages, 'en', key);
const dashboard = (key: keyof typeof dashboardMessages.en, parameters?: MessageParameters) =>
  translate(dashboardMessages, 'en', key, parameters);
const ui = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);

const draftId = '01890d57-02d8-7cc1-98a1-123456789a00';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789a01';
const runId = '01890d57-02d8-7cc1-98a1-123456789a02';
const evidenceRunId = '01890d57-02d8-7cc1-98a1-123456789a03';
const submissionId = '01890d57-02d8-7cc1-98a1-123456789a04';
const nextDraftId = '01890d57-02d8-7cc1-98a1-123456789a05';
const laterRunId = '01890d57-02d8-7cc1-98a1-123456789a08';
const failureId = '01890d57-02d8-7cc1-98a1-123456789aff';
const submittedAt = '2026-07-19T10:00:00.000Z';
const uuidV7Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

const runIdentity: Omit<Extract<EditorValidation, { status: 'queued' }>, 'status' | 'canSubmit'> = {
  purpose: 'draft_gate',
  validationRunId: runId,
  revision: 7,
  rulesetVersion: 'workshop-v1',
  matchesDraftRevision: true,
  staleReasons: [],
  isStale: false,
  queuedAt: '2026-07-19T08:00:00.000Z',
};

const passedValidation: EditorValidation = {
  ...runIdentity,
  status: 'completed',
  startedAt: '2026-07-19T08:00:01.000Z',
  completedAt: '2026-07-19T08:00:02.000Z',
  summary: { errorCount: 0, warningCount: 0, infoCount: 0, gate: 'passed' },
  canSubmit: true,
};
const queuedValidation: EditorValidation = { ...runIdentity, status: 'queued', canSubmit: false };
const runningValidation: EditorValidation = {
  ...runIdentity,
  status: 'running',
  startedAt: '2026-07-19T08:00:01.000Z',
  canSubmit: false,
};

const basePermissions: Editor['permissions'] = {
  canEdit: true,
  canValidate: true,
  canSubmit: true,
  canDeletePackage: true,
  canCreateRejectedRevision: false,
  canCreateNextVersion: true,
  canViewPrivateAssets: true,
};

function editorModel(overrides: Partial<Editor> = {}): Editor {
  return {
    package: {
      packageRecordId,
      packageId: 'pkg-test-mod',
      packageType: 'mod',
      slug: 'test_mod',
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
    permissions: basePermissions,
    ...overrides,
  };
}

function frozenEditor(): Editor {
  return editorModel({
    stage: 'awaiting_review',
    draft: { ...editorModel().draft, revision: 8, frozen: true, updatedAt: '2026-07-19T10:01:00.000Z' },
    submission: { submissionId, version: '1.2.0', submittedAt },
    permissions: { ...basePermissions, canEdit: false, canValidate: false, canSubmit: false },
  });
}

const summaryFinding: ValidationFindingV1 = {
  source: 'validation',
  ruleId: 'submission.schema',
  ruleVersion: '1',
  code: 'submission_schema_invalid',
  severity: 'error',
  message: 'Private original validation diagnostic',
  locator: { area: 'package', target: { kind: 'package' }, pointer: '/summary' },
  relatedLocators: [],
};

/** The transport projection of a stored run: the browser never sees its timestamps. */
function transportRun(validation: EditorValidation): Run {
  const { queuedAt: _queued, ...rest } = validation;
  if (rest.status === 'queued') return rest;
  if (rest.status === 'running') {
    const { startedAt: _started, ...run } = rest;
    return run;
  }
  if (rest.status === 'completed') {
    const { startedAt: _started, completedAt: _completed, ...run } = rest;
    return run;
  }
  const { startedAt: _started, failedAt: _failed, ...run } = rest;
  return run;
}

type RouteName =
  | 'editor'
  | 'diff'
  | 'findings'
  | 'run'
  | 'startValidation'
  | 'submit'
  | 'nextVersion'
  | 'deletePackage';

const routes: ReadonlyArray<readonly [RouteName, string, RegExp]> = [
  ['editor', 'GET', /^\/workshop\/api\/drafts\/[^/]+\/editor$/u],
  ['diff', 'GET', /^\/workshop\/api\/drafts\/[^/]+\/diff$/u],
  ['findings', 'GET', /^\/workshop\/api\/drafts\/[^/]+\/validation-findings$/u],
  ['run', 'GET', /^\/workshop\/api\/validation-runs\/[^/]+$/u],
  ['startValidation', 'POST', /^\/workshop\/api\/drafts\/[^/]+\/validation-runs$/u],
  ['submit', 'POST', /^\/workshop\/api\/drafts\/[^/]+\/submissions$/u],
  ['nextVersion', 'POST', /^\/workshop\/api\/authoring\/packages\/[^/]+\/next-version$/u],
  ['deletePackage', 'DELETE', /^\/workshop\/api\/authoring\/packages\/[^/]+$/u],
];

type Failure =
  | 'network'
  | Readonly<{
      status: number;
      code: string;
      failureId?: string;
      retryAfterSeconds?: number;
      /** The server applies the command, then answers with the failure. */
      committed?: boolean;
    }>;

function envelope(data: unknown, status = 200): Response {
  return Response.json({ schemaVersion: 1, data }, { status });
}

/** In-memory Workshop authoring API: draft, validation and package state behind `fetch`. */
function createWorkshopServer(initial: Editor) {
  let editor = initial;
  let findings: readonly ValidationFindingV1[] = [];
  let currentRunId = initial.validation?.validationRunId ?? null;
  let validationService: 'up' | 'failing' = 'up';
  const runs = new Map<string, Run>();
  if (initial.validation) runs.set(initial.validation.validationRunId, transportRun(initial.validation));
  const failures = new Map<RouteName, Failure>();
  const holds = new Map<RouteName, Promise<void>>();
  const writes: Array<Readonly<{ route: RouteName; data: unknown }>> = [];
  let inFlight = 0;

  function recordValidation(validation: EditorValidation) {
    editor = { ...editor, validation };
    currentRunId = validation.validationRunId;
    runs.set(validation.validationRunId, transportRun(validation));
  }

  function submit(expectedRevision: number): WorkshopAuthorSubmitDraftOutcomeTransportV1 {
    if (validationService === 'failing') {
      const failed: EditorValidation = {
        ...runIdentity,
        revision: expectedRevision,
        status: 'failed',
        startedAt: '2026-07-19T10:00:00.000Z',
        failedAt: '2026-07-19T10:00:01.000Z',
        failure: { code: 'rule_execution_failed', message: '校验服务无法完成本次检查。', retryable: true },
        canSubmit: false,
      };
      recordValidation(failed);
      return { outcome: 'validation_failed', validation: transportRun(failed) } as WorkshopAuthorSubmitDraftOutcomeTransportV1;
    }
    const revision = expectedRevision + 1;
    const evidence: EditorValidation = {
      ...passedValidation,
      purpose: 'submission_evidence',
      validationRunId: evidenceRunId,
      revision,
      canSubmit: false,
    };
    editor = { ...frozenEditor(), draft: { ...frozenEditor().draft, revision } };
    recordValidation(evidence);
    return {
      outcome: 'submitted',
      submission: { submissionId, version: '1.2.0', workItemStatus: 'awaiting_review', submittedAt, changed: true },
      validation: transportRun(evidence),
    } as WorkshopAuthorSubmitDraftOutcomeTransportV1;
  }

  function apply(route: RouteName, url: URL, data: { expectedRevision?: number } | undefined): Response {
    switch (route) {
      case 'editor':
        return envelope(editor);
      case 'diff':
        return envelope({ code: 'DRAFT_DIFF_UNAVAILABLE', message: 'not modelled' }, 404);
      case 'findings':
        return envelope({ validationRunId: currentRunId, findings, total: findings.length, nextOffset: null });
      case 'run': {
        const run = runs.get(url.pathname.split('/').at(-1)!);
        return run
          ? envelope(run)
          : envelope({ code: 'VALIDATION_RUN_NOT_FOUND', message: 'missing' }, 404);
      }
      case 'startValidation': {
        const queued: EditorValidation = { ...queuedValidation, revision: data!.expectedRevision! };
        recordValidation(queued);
        return envelope(transportRun(queued));
      }
      case 'submit':
        return envelope(submit(data!.expectedRevision!));
      case 'nextVersion':
        return envelope({
          packageRecordId,
          packageId: editor.package.packageId,
          workItemId: '01890d57-02d8-7cc1-98a1-123456789a06',
          draftId: nextDraftId,
          revision: 0,
          baseReleaseId: '01890d57-02d8-7cc1-98a1-123456789a07',
          baseVersion: '1.1.0',
        });
      case 'deletePackage':
        return envelope({ packageRecordId, releasedSlug: false, reclaimedDraftBytes: 0, cleanupBatchIds: [] });
    }
  }

  function respond(route: RouteName, url: URL, data: { expectedRevision?: number } | undefined): Response | 'network' {
    const failure = failures.get(route);
    if (failure === undefined) return apply(route, url, data);
    if (failure === 'network') return 'network';
    if (failure.committed) apply(route, url, data);
    const headers = new Headers();
    if (failure.failureId) headers.set('X-Workshop-Failure-Id', failure.failureId);
    if (failure.retryAfterSeconds) headers.set('Retry-After', String(failure.retryAfterSeconds));
    return Response.json(
      { schemaVersion: 1, data: { code: failure.code, message: `private ${route} detail` } },
      { status: failure.status, headers },
    );
  }

  const fetchStub = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const method = init?.method ?? 'GET';
    const match = routes.find(([, routeMethod, pattern]) => routeMethod === method && pattern.test(url.pathname));
    if (!match) throw new Error(`Unhandled Workshop request ${method} ${url.pathname}`);
    const [route] = match;
    const data = typeof init?.body === 'string'
      ? (JSON.parse(init.body) as { data: { expectedRevision?: number } }).data
      : undefined;
    if (method !== 'GET') writes.push({ route, data });
    // The server reads its state when the request arrives; a held response is delivered later.
    const response = respond(route, url, data);
    const hold = holds.get(route);
    if (hold) {
      holds.delete(route);
      await hold;
      return deliver(response);
    }
    inFlight += 1;
    try {
      await Promise.resolve();
      return deliver(response);
    } finally {
      inFlight -= 1;
    }
  });

  function deliver(response: Response | 'network'): Response {
    if (response === 'network') throw new TypeError('private network detail');
    return response;
  }

  return {
    fetch: fetchStub,
    get inFlight() { return inFlight; },
    get editor() { return editor; },
    update(change: (current: Editor) => Editor) { editor = change(editor); },
    /** Stores a run state as the Draft's current validation, as the runner or another page would. */
    recordValidation,
    setFindings(next: readonly ValidationFindingV1[]) { findings = next; },
    failValidationService() { validationService = 'failing'; },
    fail(route: RouteName, failure: Failure) { failures.set(route, failure); },
    /** Delays the next response on `route` until the returned release is called. */
    hold(route: RouteName) {
      let release!: () => void;
      holds.set(route, new Promise<void>((resolve) => { release = resolve; }));
      return () => act(async () => { release(); await Promise.resolve(); });
    },
    writesTo(route: RouteName) {
      return writes.filter((write) => write.route === route).map((write) => write.data);
    },
  };
}

let server: ReturnType<typeof createWorkshopServer>;

/** Lets the reads a render or click started reach the screen. */
async function settle() {
  await act(async () => {
    for (let tick = 0; tick < 5 || server.inFlight > 0; tick += 1) {
      if (vi.isFakeTimers()) await vi.advanceTimersByTimeAsync(0);
      else await new Promise((resolve) => { setTimeout(resolve, 0); });
    }
  });
}

/** Clicks like a person and lets the requests it started answer. */
async function click(element: HTMLElement) {
  fireEvent.click(element);
  await settle();
}

async function renderWorkspace(
  editor: Editor = editorModel(),
  prepare?: (workshop: typeof server) => void,
) {
  server = createWorkshopServer(editor);
  prepare?.(server);
  vi.stubGlobal('fetch', server.fetch);
  render(
    <WorkshopDataProvider>
      <DraftEditorShell editor={editor}>
        <VersionSubmissionWorkspace editor={editor} />
      </DraftEditorShell>
    </WorkshopDataProvider>,
  );
  await settle();
}

const validateButton = () => screen.getByRole('button', { name: t('versionsubmissionworkspace.startValidation') });
const retryValidationButton = () => screen.getByRole('button', { name: t('versionsubmissionworkspace.retryStart') });
const submitButton = () => screen.getByRole('button', { name: t('versionsubmissionworkspace.submitForReview') });
const noticeName = t('releasecard.publicationActions');
const openNoticeDetails = async () => {
  await click(await screen.findByRole('button', {
    name: ui('viewFeedback', { label: noticeName, tone: ui('error') }),
  }));
  return screen.getByRole('dialog', { name: ui('feedbackDetails', { label: noticeName, tone: ui('error') }) });
};
// The phone top bar and the sidebar footer both carry the save status; CSS shows one per breakpoint.
const openSaveFailureDetails = async () => {
  const [viewDetails] = await screen.findAllByRole('button', { name: t('autosavestatus.viewFailureDetails') });
  await click(viewDetails!);
};
const releaseAction = {
  Validate: { button: validateButton, route: 'startValidation', operation: 'validate_draft' },
  Submit: { button: submitButton, route: 'submit', operation: 'submit_draft' },
} as const;

beforeEach(() => {
  navigation.prefetch.mockReset();
  navigation.push.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('VersionSubmissionWorkspace publication progress', () => {
  it('presents a publication failure through localized safe copy, not the stored safeMessage', async () => {
    const failure = {
      code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
      classification: 'infrastructure',
      retryable: true,
      safeMessage: 'PRIVATE_PROVIDER_MARKER',
    } as const;
    await renderWorkspace(editorModel({
      publication: {
        releasePublicationId: nextDraftId,
        version: '1.2.0',
        status: 'failed',
        failure,
        createdAt: submittedAt,
        updatedAt: submittedAt,
      },
    }));

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(presentPublicationFailure(failure, 'en'));
    expect(alert).not.toHaveTextContent('PRIVATE_PROVIDER_MARKER');
  });

  it('shows the published stage once the lifecycle poll sees publication succeed', async () => {
    vi.useFakeTimers();
    const publishing = editorModel({
      stage: 'publishing',
      draft: { ...editorModel().draft, frozen: true },
      submission: { submissionId, version: '1.2.0', submittedAt },
      publication: {
        releasePublicationId: nextDraftId,
        version: '1.2.0',
        status: 'running',
        failure: null,
        createdAt: submittedAt,
        updatedAt: submittedAt,
      },
      permissions: {
        ...basePermissions,
        canEdit: false,
        canValidate: false,
        canSubmit: false,
        canDeletePackage: false,
        canCreateNextVersion: false,
      },
    });
    const progress = (stage: keyof typeof dashboardMessages.en) => ({
      name: dashboard('dashboardstatusprogress.publicationProgress', { value1: dashboard(stage) }),
    });
    await renderWorkspace(publishing);
    expect(screen.getByRole('list', progress('dashboardStageCopy.publishing'))).toBeVisible();

    server.update((editor) => ({
      ...editor,
      stage: 'published',
      publication: { ...editor.publication!, status: 'succeeded' },
    }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    await settle();

    expect(screen.getByRole('list', progress('dashboardStatItems.published'))).toBeVisible();
    expect(screen.queryByRole('list', progress('dashboardStageCopy.publishing'))).not.toBeInTheDocument();
  });
});

describe('VersionSubmissionWorkspace package actions', () => {
  const editableWithoutDeletion = () => editorModel({
    permissions: { ...basePermissions, canDeletePackage: false, canCreateNextVersion: true },
  });

  it('offers Edit under work actions and hides the danger zone when deletion is not allowed', async () => {
    await renderWorkspace(editableWithoutDeletion());

    expect(within(screen.getByRole('region', { name: t('versionsubmissionworkspace.workActions') }))
      .getByRole('button', { name: t('versionsubmissionworkspace.edit') })).toBeEnabled();
    expect(screen.queryByRole('region', { name: t('versionsubmissionworkspace.dangerousActions') }))
      .not.toBeInTheDocument();
  });

  it('requests a next-version draft and shows Opening… while it is created', async () => {
    await renderWorkspace(editableWithoutDeletion());
    server.hold('nextVersion');

    await click(screen.getByRole('button', { name: t('versionsubmissionworkspace.edit') }));

    expect(screen.getByRole('button', { name: t('versionsubmissionworkspace.opening') })).toBeDisabled();
    expect(server.writesTo('nextVersion')).toEqual([
      { clientRequestId: expect.stringMatching(uuidV7Pattern) },
    ]);
  });

  it('opens the created next-version draft and restores the Edit action', async () => {
    await renderWorkspace(editableWithoutDeletion());

    await click(screen.getByRole('button', { name: t('versionsubmissionworkspace.edit') }));

    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledWith(`/workshop/drafts/${nextDraftId}/basic`);
    });
    expect(screen.getByRole('button', { name: t('versionsubmissionworkspace.edit') })).toBeEnabled();
  });

  it('asks for confirmation before deleting the work', async () => {
    await renderWorkspace();

    await click(screen.getByRole('button', { name: t('versionsubmissionworkspace.deleteWork') }));

    expect(screen.getByRole('dialog', { name: t('versionsubmissionworkspace.deleteWork') })).toBeVisible();
    expect(server.writesTo('deletePackage')).toEqual([]);
  });

  it('deletes the package and shows Deleting… while the deletion is pending', async () => {
    await renderWorkspace();
    server.hold('deletePackage');

    await click(screen.getByRole('button', { name: t('versionsubmissionworkspace.deleteWork') }));
    const dialog = screen.getByRole('dialog', { name: t('versionsubmissionworkspace.deleteWork') });
    await click(within(dialog).getByRole('button', { name: t('versionsubmissionworkspace.permanentlyDelete') }));

    expect(within(dialog).getByRole('button', { name: t('styleeditor.deleting') })).toBeDisabled();
    expect(server.writesTo('deletePackage')).toHaveLength(1);
  });

  it('returns to the dashboard after the package is deleted', async () => {
    await renderWorkspace();

    await click(screen.getByRole('button', { name: t('versionsubmissionworkspace.deleteWork') }));
    await click(within(screen.getByRole('dialog')).getByRole('button', {
      name: t('versionsubmissionworkspace.permanentlyDelete'),
    }));

    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledWith('/workshop/dashboard');
    });
  });
});

describe('VersionSubmissionWorkspace release gate', () => {
  it('requires a current passing validation before submission', async () => {
    await renderWorkspace();

    expect(validateButton()).toBeEnabled();
    expect(submitButton()).toBeDisabled();
    expect(screen.getByText(t('submissionreadinessdescription.validateFirstAfterItPassesSubmitForReview')))
      .toBeInTheDocument();
  });

  it('enables both release actions for a completed passing validation', async () => {
    await renderWorkspace(editorModel({ validation: passedValidation }));

    expect(await screen.findByText(t('validationstatus.validationPassed'))).toBeInTheDocument();
    expect(validateButton()).toBeEnabled();
    expect(submitButton()).toBeEnabled();
  });

  it('disables the release actions while the draft is frozen', async () => {
    await renderWorkspace(frozenEditor());

    expect(validateButton()).toBeDisabled();
    expect(submitButton()).toBeDisabled();
  });

  it('locks both release actions while a validation run is running', async () => {
    await renderWorkspace(editorModel({ validation: runningValidation }));

    expect(validateButton()).toBeDisabled();
    expect(submitButton()).toBeDisabled();
  });

  it('offers Retry validation instead of Submit while a run is queued', async () => {
    await renderWorkspace(editorModel({ validation: queuedValidation }));

    expect(retryValidationButton()).toBeEnabled();
    expect(submitButton()).toBeDisabled();
  });

  it('restarts a queued run at the draft revision without submitting', async () => {
    await renderWorkspace(editorModel({ validation: queuedValidation }));

    await click(retryValidationButton());

    await waitFor(() => {
      expect(server.writesTo('startValidation')).toEqual([{ draftId, expectedRevision: 7 }]);
    });
    expect(server.writesTo('submit')).toEqual([]);
  });

  it('does not announce an empty operation result by default', async () => {
    await renderWorkspace();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('VersionSubmissionWorkspace validation', () => {
  it('marks Validate busy while the start request is pending', async () => {
    await renderWorkspace();
    server.hold('startValidation');

    await click(validateButton());

    expect(validateButton()).toBeDisabled();
    expect(validateButton()).toHaveAttribute('aria-busy', 'true');
  });

  it('keeps the new validation when a slower focus refresh started before it completes', async () => {
    await renderWorkspace();
    const releaseFocusRefresh = server.hold('editor');
    window.dispatchEvent(new Event('focus'));

    await click(validateButton());
    await waitFor(() => {
      expect(retryValidationButton()).toBeEnabled();
    });
    await releaseFocusRefresh();

    expect(screen.getByText(t('validationstatus.queued'))).toBeInTheDocument();
    expect(retryValidationButton()).toBeEnabled();
    expect(submitButton()).toBeDisabled();
  });

  it('keeps a completed run when a slower shell read that saw it queued arrives later', async () => {
    vi.useFakeTimers();
    await renderWorkspace();
    const releaseShellRead = server.hold('editor');
    await click(validateButton());

    server.recordValidation(passedValidation);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_500);
    });
    await releaseShellRead();
    await settle();

    expect(screen.getByText(t('validationstatus.validationPassed'))).toBeInTheDocument();
    expect(submitButton()).toBeEnabled();
  });

  it('adopts a new run that a later shell read reports', async () => {
    await renderWorkspace(editorModel({ validation: passedValidation }));
    server.recordValidation({ ...queuedValidation, validationRunId: laterRunId });

    window.dispatchEvent(new Event('focus'));
    await settle();

    expect(screen.getByText(t('validationstatus.queued'))).toBeInTheDocument();
    expect(submitButton()).toBeDisabled();
  });

  it('lists findings from a completed report with localized copy and a locator link', async () => {
    await renderWorkspace(editorModel({ validation: passedValidation }), (workshop) => {
      workshop.setFindings([summaryFinding]);
    });

    expect(await screen.findByText(presentFindingCode(summaryFinding, 'en'))).toBeInTheDocument();
    expect(screen.queryByText(summaryFinding.message)).not.toBeInTheDocument();
    expect(screen.getByRole('link', {
      name: t('issuerow.goTo', { value1: t('basicinformationform.basicInformation') }),
    })).toBeInTheDocument();
  });

  it('shows a safe findings error when the findings cannot be loaded', async () => {
    await renderWorkspace(editorModel({ validation: passedValidation }), (workshop) => {
      workshop.fail('findings', 'network');
    });

    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.queryByText('private network detail')).not.toBeInTheDocument();
  });

  it('exposes stopped polling diagnostics with the read operation after repeated failures', async () => {
    vi.useFakeTimers();
    await renderWorkspace(editorModel({ validation: queuedValidation }), (workshop) => {
      workshop.fail('run', { status: 503, code: 'SERVICE_UNAVAILABLE', failureId });
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    await settle();

    const pollAlert = screen.getByRole('alert');
    expect(pollAlert).toHaveTextContent(t('versionsubmissionworkspace.validationStatusCouldNotBeRefreshedRepeatedly'));
    const report = within(pollAlert).getByText(new RegExp(failureId, 'u'));
    expect(report).toHaveTextContent('SERVICE_UNAVAILABLE');
    expect(report).toHaveTextContent('read_validation_run');
    expect(within(pollAlert).getByRole('button', { name: t('commonrelationshortcut.retry') })).toBeEnabled();
    expect(pollAlert).not.toHaveTextContent('private run detail');
  });
});

describe('VersionSubmissionWorkspace submission', () => {
  async function renderAndSubmit() {
    await renderWorkspace(editorModel({ validation: passedValidation }));
    await click(submitButton());
  }

  it('announces the submission in the notice slot', async () => {
    await renderAndSubmit();

    expect(await screen.findByRole('status', { name: noticeName }))
      .toHaveTextContent(t('versionsubmissionworkspace.submittedForReviewEditingIsDisabledDuringReview'));
  });

  it('locks both release actions after submitting', async () => {
    await renderAndSubmit();

    await waitFor(() => {
      expect(validateButton()).toBeDisabled();
    });
    expect(submitButton()).toBeDisabled();
  });

  it('shows the submission evidence result after submitting', async () => {
    await renderAndSubmit();

    expect(await screen.findByText(t('validationstatus.passedValidationAtSubmission'))).toBeInTheDocument();
  });

  it('reports a submission whose validation could not finish as an error notice', async () => {
    await renderWorkspace(editorModel({ validation: passedValidation }));
    server.failValidationService();

    await click(submitButton());

    expect(await screen.findByRole('alert', { name: noticeName }))
      .toHaveTextContent(t('versionsubmissionworkspace.theCheckServiceCouldNotCompleteValidationNoReview'));
    expect(submitButton()).toBeDisabled();
  });
});

describe('VersionSubmissionWorkspace release command failures', () => {
  describe.each(Object.entries(releaseAction))('%s', (_label, { button, route, operation }) => {
    async function renderAndFail(failure: Failure) {
      await renderWorkspace(editorModel({ validation: passedValidation }));
      server.fail(route, failure);
      await click(button());
    }
    const rateLimited = { status: 429, code: 'VALIDATION_RATE_LIMITED', failureId, retryAfterSeconds: 60 } as const;
    const integrity = { status: 422, code: 'SOURCE_BINDING_INVALID', failureId } as const;

    it('keeps the action available after a rate-limited admission without leaking its detail', async () => {
      await renderAndFail(rateLimited);

      expect(await screen.findByRole('alert', { name: noticeName })).toBeInTheDocument();
      expect(button()).toBeEnabled();
      expect(screen.queryByText(`private ${route} detail`)).not.toBeInTheDocument();
    });

    it('carries the rate-limited admission diagnostics in the notice details', async () => {
      await renderAndFail(rateLimited);

      const report = within(await openNoticeDetails()).getByText(new RegExp(failureId, 'u'));
      expect(report).toHaveTextContent('VALIDATION_RATE_LIMITED');
      expect(report).toHaveTextContent(operation);
    });

    it('gives integrity guidance without blaming images and keeps the action available', async () => {
      await renderAndFail(integrity);

      expect(await screen.findByRole('alert', { name: noticeName }))
        .toHaveTextContent(authoring('presentworkshopauthoringfailure.draftContentAndReferencedAssetsCouldNotBeVerified'));
      expect(button()).toBeEnabled();
      expect(screen.queryByText(`private ${route} detail`)).not.toBeInTheDocument();
    });

    it('carries the integrity failure id in the notice details', async () => {
      await renderAndFail(integrity);

      expect(within(await openNoticeDetails()).getByText(new RegExp(failureId, 'u'))).toBeInTheDocument();
    });

    it('sends the command again on retry and keeps the integrity guidance', async () => {
      await renderAndFail(integrity);
      await screen.findByRole('alert', { name: noticeName });

      await click(button());

      await waitFor(() => {
        expect(server.writesTo(route)).toHaveLength(2);
      });
      expect(await screen.findByRole('alert', { name: noticeName }))
        .toHaveTextContent(authoring('presentworkshopauthoringfailure.draftContentAndReferencedAssetsCouldNotBeVerified'));
      await waitFor(() => {
        expect(button()).toBeEnabled();
      });
    });
  });

  // An unconfirmed 503 that no read can attribute: the validation committed and
  // the submission did not, but both confirming reads fail.
  const unconfirmed = [
    ['Validate', releaseAction.Validate, { committed: true }, 'network'],
    ['Submit', releaseAction.Submit, { committed: false }, 'network'],
  ] as const;

  async function failUnconfirmed(
    action: (typeof unconfirmed)[number][1],
    committed: boolean,
    recovery: 'network' | null,
  ) {
    await renderWorkspace(editorModel({ validation: passedValidation }));
    server.fail(action.route, { status: 503, code: 'SERVICE_UNAVAILABLE', failureId, committed });
    if (recovery) server.fail('editor', recovery);
    await click(action.button());
    await openSaveFailureDetails();
  }

  it.each(unconfirmed)('keeps the original 503 diagnostics in the save failure dialog for %s', async (_label, action, { committed }, recovery) => {
    await failUnconfirmed(action, committed, recovery);

    const report = within(screen.getByRole('dialog')).getByText(new RegExp(failureId, 'u'));
    expect(report).toHaveTextContent(action.operation);
    expect(report).toHaveTextContent('SERVICE_UNAVAILABLE');
    expect(screen.queryByText(`private ${action.route} detail`)).not.toBeInTheDocument();
    expect(screen.queryByText('private network detail')).not.toBeInTheDocument();
  });

  it.each(unconfirmed)('keeps the original 503 diagnostics in the notice details for %s', async (_label, action, { committed }, recovery) => {
    await failUnconfirmed(action, committed, recovery);
    await click(screen.getByRole('button', { name: t('autosavestatus.returnToDraft') }));

    const report = within(await openNoticeDetails()).getByText(new RegExp(failureId, 'u'));
    expect(report).toHaveTextContent(action.operation);
    expect(report).toHaveTextContent('SERVICE_UNAVAILABLE');
  });

  describe('a committed validation whose response was lost', () => {
    async function renderAndLoseValidationResponse() {
      await renderWorkspace();
      server.fail('startValidation', { status: 503, code: 'SERVICE_UNAVAILABLE', failureId, committed: true });
    }

    it('adopts the committed run without blocking the draft', async () => {
      await renderAndLoseValidationResponse();

      await click(validateButton());

      expect(await screen.findByText(t('validationstatus.queued'))).toBeInTheDocument();
      expect(retryValidationButton()).toBeEnabled();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('blocks the draft when another page changed it after the run started', async () => {
      await renderAndLoseValidationResponse();
      const releaseValidationResponse = server.hold('startValidation');
      await click(validateButton());
      server.update((editor) => ({
        ...editor,
        draft: { ...editor.draft, revision: 8 },
        validation: {
          ...editor.validation!,
          matchesDraftRevision: false,
          staleReasons: ['revision_changed'],
          isStale: true,
        },
      }));

      await releaseValidationResponse();
      await settle();
      await openSaveFailureDetails();

      expect(screen.getByRole('dialog', { name: t('autosavestatus.reloadTheDraft') })).toBeVisible();
    });
  });

  it('shows reload diagnostics and applied-changes guidance when the reload after an accepted validation fails', async () => {
    await renderWorkspace();
    server.fail('editor', { status: 503, code: 'SERVICE_UNAVAILABLE', failureId });

    await click(validateButton());
    await openSaveFailureDetails();

    const dialog = screen.getByRole('dialog');
    const report = within(dialog).getByText(new RegExp(failureId, 'u'));
    expect(report).toHaveTextContent('SERVICE_UNAVAILABLE');
    expect(report).toHaveTextContent('validate_draft');
    expect(dialog).toHaveTextContent(authoring('failure.reloadAfterCommit'));
    expect(server.writesTo('startValidation')).toHaveLength(1);
  });
});
