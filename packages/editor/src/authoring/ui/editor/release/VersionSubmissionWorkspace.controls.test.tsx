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

import type { WorkshopAuthoringEditorReadModelV1, WorkshopDraftUpdatePreview } from '@daoyuan/editor/authoring/domain';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { presentAuthoringValidationFailure } from '../../failures';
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
    validationUnavailable: false,
    submission: null,
    rejection: null,
    publication: null,
    permissions: basePermissions,
    ...overrides,
  };
}

const passingEditor = () => editorModel({ validation: passedValidation });

type Publication = NonNullable<Editor['publication']>;

function publication(status: Publication['status'], failure: Publication['failure'] = null): Publication {
  return {
    releasePublicationId: nextDraftId,
    version: '1.2.0',
    status,
    failure,
    createdAt: submittedAt,
    updatedAt: submittedAt,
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

const keptEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789b01';
/** One entry is now off by default, and it has the text of the draft's only replacement. */
const updatePreview: WorkshopDraftUpdatePreview = {
  draftId, revision: 7, version: '1.2.0', baselineVersion: '1.1.0', additions: 2,
  enabled: { newInstall: 1, update: { publishedDefaults: 2, allOff: 0, unreadable: 1 } },
  entries: [{
    entryId: keptEntryId, type: 'worldbook', label: 'Old snow', outcome: 'stays-on', publishedDefault: true, draftDefault: false,
  }],
  owners: [{ ownerId: 'daoyuan.core', version: '5.2.0' }],
  overlaps: [{
    entryId: keptEntryId, label: 'Old snow', replacementId: 'entry_01890d57-02d8-7cc1-98a1-123456789b02', replacementLabel: 'New snow',
    target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' },
    fields: ['/content/worldbook/content', '/content/worldbook/keys'], sharedKeys: ['snow'],
  }],
  overlapsTruncated: false,
  unchecked: [],
};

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
  | 'updatePreview'
  | 'findings'
  | 'run'
  | 'startValidation'
  | 'submit'
  | 'nextVersion'
  | 'deletePackage';

const routes: ReadonlyArray<readonly [RouteName, string, RegExp]> = [
  ['editor', 'GET', /^\/workshop\/api\/drafts\/[^/]+\/editor$/u],
  ['diff', 'GET', /^\/workshop\/api\/drafts\/[^/]+\/diff$/u],
  ['updatePreview', 'GET', /^\/workshop\/api\/drafts\/[^/]+\/update-preview$/u],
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
  let started = 0;
  let answered = 0;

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
      case 'updatePreview':
        return envelope(updatePreview);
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
    started += 1;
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
      answered += 1;
      return deliver(response);
    }
    inFlight += 1;
    try {
      await Promise.resolve();
      return deliver(response);
    } finally {
      inFlight -= 1;
      answered += 1;
    }
  });

  function deliver(response: Response | 'network'): Response {
    if (response === 'network') throw new TypeError('private network detail');
    return response;
  }

  return {
    fetch: fetchStub,
    get inFlight() { return inFlight; },
    /** Requests received and responses delivered so far, held ones included once released. */
    get activity() { return { started, answered }; },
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
const clock = installEffectTestClock();

type Activity = ReturnType<typeof createWorkshopServer>['activity'];

/**
 * Lets the requests an action started answer and reach the screen: waits until
 * a request started or a held response arrived since `before`, the activity
 * taken before the action, and no response is still on its way. A held request
 * waits for its release.
 */
async function settle(before: Activity) {
  await act(async () => {
    await vi.waitFor(() => {
      const { started, answered } = server.activity;
      if (started === before.started && answered === before.answered) {
        throw new Error('No request has started or answered since the action');
      }
      if (server.inFlight > 0) throw new Error(`${server.inFlight} requests are still in flight`);
    });
  });
}

/** Clicks like a person and lets the requests it started answer. */
async function click(element: HTMLElement) {
  const before = server.activity;
  fireEvent.click(element);
  await settle(before);
}

/** Clicks a control that only changes the page, such as one opening a dialog. */
async function clickLocal(element: HTMLElement) {
  await act(async () => { fireEvent.click(element); });
}

async function renderWorkspace(
  editor: Editor = editorModel(),
  prepare?: (workshop: typeof server) => void,
) {
  server = createWorkshopServer(editor);
  prepare?.(server);
  vi.stubGlobal('fetch', server.fetch);
  render(
    <clock.Provider>
      <WorkshopDataProvider>
        <DraftEditorShell editor={editor}>
          <VersionSubmissionWorkspace editor={editor} />
        </DraftEditorShell>
      </WorkshopDataProvider>
    </clock.Provider>,
  );
  await settle({ started: 0, answered: 0 });
}

const validateButton = () => screen.getByRole('button', { name: t('versionsubmissionworkspace.startValidation') });
const retryValidationButton = () => screen.getByRole('button', { name: t('versionsubmissionworkspace.retryStart') });
const submitButton = () => screen.getByRole('button', { name: t('versionsubmissionworkspace.submitForReview') });
const noticeName = t('releasecard.publicationActions');
const openNoticeDetails = async () => {
  await clickLocal(await screen.findByRole('button', {
    name: ui('viewFeedback', { label: noticeName, tone: ui('error') }),
  }));
  return screen.getByRole('dialog', { name: ui('feedbackDetails', { label: noticeName, tone: ui('error') }) });
};
// The phone top bar and the sidebar footer both carry the save status; CSS shows one per breakpoint.
const openSaveFailureDetails = async () => {
  const [viewDetails] = await screen.findAllByRole('button', { name: t('autosavestatus.viewFailureDetails') });
  await clickLocal(viewDetails!);
};
/** The diagnostics report inside `container` that names the failure ID. */
const failureReport = (container: HTMLElement) => within(container).getByText(new RegExp(failureId, 'u'));
const releaseAction = {
  Validate: { button: validateButton, route: 'startValidation', operation: 'validate_draft' },
  Submit: { button: submitButton, route: 'submit', operation: 'submit_draft' },
} as const;

beforeEach(() => {
  navigation.prefetch.mockReset();
  navigation.push.mockReset();
});

afterEach(() => {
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
    await renderWorkspace(editorModel({ publication: publication('failed', failure) }));

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(presentPublicationFailure(failure, 'en'));
    expect(alert).not.toHaveTextContent('PRIVATE_PROVIDER_MARKER');
  });

  it('shows the published stage once the lifecycle poll sees publication succeed', async () => {
    const publishing = editorModel({
      stage: 'publishing',
      draft: { ...editorModel().draft, frozen: true },
      submission: { submissionId, version: '1.2.0', submittedAt },
      publication: publication('running'),
      permissions: {
        ...basePermissions,
        canEdit: false,
        canValidate: false,
        canSubmit: false,
        canDeletePackage: false,
        canCreateNextVersion: false,
      },
    });
    const publishStep = () => within(screen.getByRole('list', { name: t('releasecard.publicationSteps') }))
      .getAllByRole('listitem')[2]!;
    await renderWorkspace(publishing);
    expect(publishStep()).toHaveTextContent(t('releasestep.inProgress'));
    expect(publishStep()).toHaveAttribute('aria-current', 'step');

    server.update((editor) => ({
      ...editor,
      stage: 'published',
      publication: { ...editor.publication!, status: 'succeeded' },
    }));
    const before = server.activity;
    await clock.advance('5 seconds');
    await settle(before);

    expect(publishStep()).toHaveTextContent(t('statusCopy.published'));
    expect(publishStep()).not.toHaveAttribute('aria-current');
  });
});

describe('VersionSubmissionWorkspace package actions', () => {
  const editableWithoutDeletion = () => editorModel({
    permissions: { ...basePermissions, canDeletePackage: false, canCreateNextVersion: true },
  });

  it('offers Edit for a new version and hides Delete work when deletion is not allowed', async () => {
    await renderWorkspace(editableWithoutDeletion());

    expect(within(screen.getByRole('region', { name: t('versionsubmissionworkspace.editWork') }))
      .getByRole('button', { name: t('versionsubmissionworkspace.edit') })).toBeEnabled();
    expect(screen.queryByRole('region', { name: t('versionsubmissionworkspace.deleteWork') }))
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

  async function openDeleteDialog() {
    await clickLocal(within(screen.getByRole('region', { name: t('versionsubmissionworkspace.deleteWork') }))
      .getByRole('button', { name: t('versionsubmissionworkspace.permanentlyDelete') }));
    return screen.getByRole('dialog', { name: t('versionsubmissionworkspace.deleteThisWork') });
  }
  const permanentlyDelete = (dialog: HTMLElement) => click(
    within(dialog).getByRole('button', { name: t('versionsubmissionworkspace.deleteWork') }),
  );

  it('asks for confirmation before deleting the work', async () => {
    await renderWorkspace();

    expect(await openDeleteDialog()).toBeVisible();
    expect(server.writesTo('deletePackage')).toEqual([]);
  });

  it('deletes the package and shows Deleting… while the deletion is pending', async () => {
    await renderWorkspace();
    server.hold('deletePackage');

    const dialog = await openDeleteDialog();
    await permanentlyDelete(dialog);

    expect(within(dialog).getByRole('button', { name: t('styleeditor.deleting') })).toBeDisabled();
    expect(server.writesTo('deletePackage')).toHaveLength(1);
  });

  it('returns to the dashboard after the package is deleted', async () => {
    await renderWorkspace();

    await permanentlyDelete(await openDeleteDialog());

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
    expect(screen.getByText(t('releasevalidation.validateThenSubmit')))
      .toBeInTheDocument();
  });

  it('counts the files of the version against the release limit', async () => {
    await renderWorkspace();

    // The manifest and two entries.
    expect(screen.getByText(t('releasestats.files')).nextElementSibling)
      .toHaveTextContent(t('releasestats.filesOfLimit', { value1: '3', value2: '4,608' }));
  });

  it('keeps submission closed but validation open while the evidence is unavailable', async () => {
    await renderWorkspace(editorModel({ validation: null, validationUnavailable: true }));

    expect(screen.getByText(t('validationstatus.unavailable'))).toBeInTheDocument();
    expect(screen.getByText(t('releasevalidation.resultsUnavailable')))
      .toBeInTheDocument();
    expect(validateButton()).toBeEnabled();
    expect(submitButton()).toBeDisabled();
  });

  it('enables both release actions for a completed passing validation', async () => {
    await renderWorkspace(passingEditor());

    expect(await screen.findByText(t('validationstatus.validationPassed'))).toBeInTheDocument();
    expect(validateButton()).toBeEnabled();
    expect(submitButton()).toBeEnabled();
  });

  it.each([
    ['the draft is frozen', frozenEditor],
    ['a validation run is running', () => editorModel({ validation: runningValidation })],
  ] as const)('locks both release actions while %s', async (_state, editor) => {
    await renderWorkspace(editor());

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

describe('VersionSubmissionWorkspace existing installs', () => {
  const railEntry = () => screen.queryByRole('button', { name: t('updatechanges.title') });
  const previewReads = () => server.fetch.mock.calls.filter(([input]) => String(input).includes('/update-preview')).length;

  it('compares a new install with an update once the author opens it, and links to the entries behind it', async () => {
    const baseRelease = { releaseId: nextDraftId, version: '1.1.0', publishedAt: submittedAt };
    await renderWorkspace(editorModel({ baseRelease }));
    expect(previewReads()).toBe(0);

    await click(railEntry()!);

    expect(previewReads()).toBe(1);
    const counts = (label: string) => screen.getByText(label).nextElementSibling;
    expect(counts(t('updatechanges.newInstall'))).toHaveTextContent(t('updatechanges.enabledOf', { value1: 1, value2: 2 }));
    expect(counts(t('updatechanges.publishedDefaults', { value1: '1.1.0' })))
      .toHaveTextContent(t('updatechanges.enabledOf', { value1: 2, value2: 2 }));
    const switches = within(screen.getByRole('list', { name: t('updatechanges.entries') }));
    expect(switches.getByRole('listitem')).toHaveTextContent(t('updatechanges.staysOn'));
    expect(switches.getByRole('link', { name: 'Old snow' })).toHaveAttribute('href', expect.stringContaining(`entry=${keptEntryId}`));
    const overlap = within(screen.getByRole('list', { name: t('updatechanges.overlaps') })).getByRole('listitem');
    expect(overlap).toHaveTextContent(t('updatechanges.sameText', { value1: 'New snow' }));
    expect(overlap).toHaveTextContent(t('updatechanges.sharedKeys', { value1: 'New snow', value2: 'snow' }));
  });

  it('is not offered before the first release', async () => {
    await renderWorkspace();

    expect(railEntry()).not.toBeInTheDocument();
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
    await renderWorkspace();
    const releaseShellRead = server.hold('editor');
    await click(validateButton());

    server.recordValidation(passedValidation);
    const before = server.activity;
    await clock.advance(1_500);
    await releaseShellRead();
    await settle(before);

    expect(screen.getByText(t('validationstatus.validationPassed'))).toBeInTheDocument();
    expect(submitButton()).toBeEnabled();
  });

  it('adopts a new run that a later shell read reports', async () => {
    await renderWorkspace(passingEditor());
    server.recordValidation({ ...queuedValidation, validationRunId: laterRunId });

    const before = server.activity;
    window.dispatchEvent(new Event('focus'));
    await settle(before);

    expect(screen.getByText(t('validationstatus.queued'))).toBeInTheDocument();
    expect(submitButton()).toBeDisabled();
  });

  it('counts the errors of a failed report and opens them in the Issues drawer', async () => {
    const failedValidation: EditorValidation = {
      ...passedValidation,
      summary: { errorCount: 1, warningCount: 0, infoCount: 0, gate: 'blocked' },
      canSubmit: false,
    };
    await renderWorkspace(editorModel({ validation: failedValidation }), (workshop) => {
      workshop.setFindings([summaryFinding]);
    });

    expect(screen.getByText(t('releasevalidation.oneError'))).toBeInTheDocument();
    expect(submitButton()).toBeDisabled();
    await clickLocal(screen.getByRole('button', { name: t('releasevalidation.openIssues') }));

    const drawer = await screen.findByRole('dialog', { name: t('authoringissuesdrawer.issueList') });
    expect(within(drawer).getByText(presentFindingCode(summaryFinding, 'en'))).toBeInTheDocument();
  });

  it('exposes stopped polling diagnostics with the read operation after repeated failures', async () => {
    await renderWorkspace(editorModel({ validation: queuedValidation }), (workshop) => {
      workshop.fail('run', { status: 503, code: 'SERVICE_UNAVAILABLE', failureId });
    });

    // The poll reads after 1.5, 2.25 and 3.375 seconds and stops after the third failure.
    for (const delay of [1_500, 2_250, 3_375]) {
      const before = server.activity;
      await clock.advance(delay);
      await settle(before);
    }

    const pollAlert = screen.getByRole('alert');
    expect(pollAlert).toHaveTextContent(t('versionsubmissionworkspace.validationStatusCouldNotBeRefreshedRepeatedly'));
    const report = failureReport(pollAlert);
    expect(report).toHaveTextContent('SERVICE_UNAVAILABLE');
    expect(report).toHaveTextContent('get_validation_run');
    expect(within(pollAlert).getByRole('button', { name: t('commonrelationshortcut.retry') })).toBeEnabled();
    expect(pollAlert).not.toHaveTextContent('private run detail');
  });
});

describe('VersionSubmissionWorkspace submission', () => {
  async function renderAndSubmit() {
    await renderWorkspace(passingEditor());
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

    expect(await screen.findByText(t('validationstatus.submitted'))).toBeInTheDocument();
  });

  it('reports a submission whose validation could not finish as an error notice', async () => {
    await renderWorkspace(passingEditor());
    server.failValidationService();

    await click(submitButton());

    expect(await screen.findByRole('alert', { name: noticeName }))
      .toHaveTextContent(t('versionsubmissionworkspace.nothingWasSubmitted', {
        value1: presentAuthoringValidationFailure('rule_execution_failed', 'en'),
      }));
    expect(submitButton()).toBeDisabled();
  });
});

describe('VersionSubmissionWorkspace release command failures', () => {
  describe.each(Object.entries(releaseAction))('%s', (_label, { button, route, operation }) => {
    async function renderAndFail(failure: Failure) {
      await renderWorkspace(passingEditor());
      server.fail(route, failure);
      await click(button());
    }
    const rateLimited = { status: 429, code: 'RATE_LIMITED', failureId, retryAfterSeconds: 60 } as const;
    const integrity = { status: 422, code: 'SOURCE_BINDING_INVALID', failureId } as const;

    it('keeps the action available after a rate-limited admission without leaking its detail', async () => {
      await renderAndFail(rateLimited);

      expect(await screen.findByRole('alert', { name: noticeName })).toBeInTheDocument();
      expect(button()).toBeEnabled();
      expect(screen.queryByText(`private ${route} detail`)).not.toBeInTheDocument();
    });

    it('carries the rate-limited admission diagnostics in the notice details', async () => {
      await renderAndFail(rateLimited);

      const report = failureReport(await openNoticeDetails());
      expect(report).toHaveTextContent('RATE_LIMITED');
      expect(report).toHaveTextContent(operation);
    });

    it('gives integrity guidance without blaming images and keeps the action available', async () => {
      await renderAndFail(integrity);

      expect(await screen.findByRole('alert', { name: noticeName }))
        .toHaveTextContent(authoring('presentworkshopauthoringfailure.draftContentAndReferencedAssetsCouldNotBeVerified'));
      expect(button()).toBeEnabled();
      expect(screen.queryByText(`private ${route} detail`)).not.toBeInTheDocument();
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
    await renderWorkspace(passingEditor());
    server.fail(action.route, { status: 503, code: 'SERVICE_UNAVAILABLE', failureId, committed });
    if (recovery) server.fail('editor', recovery);
    await click(action.button());
    await openSaveFailureDetails();
  }

  it.each(unconfirmed)('keeps the original 503 diagnostics in the save failure dialog for %s', async (_label, action, { committed }, recovery) => {
    await failUnconfirmed(action, committed, recovery);

    const report = failureReport(screen.getByRole('dialog'));
    expect(report).toHaveTextContent(action.operation);
    expect(report).toHaveTextContent('SERVICE_UNAVAILABLE');
    expect(screen.queryByText(`private ${action.route} detail`)).not.toBeInTheDocument();
    expect(screen.queryByText('private network detail')).not.toBeInTheDocument();
  });

  it.each(unconfirmed)('keeps the original 503 diagnostics in the notice details for %s', async (_label, action, { committed }, recovery) => {
    await failUnconfirmed(action, committed, recovery);
    await clickLocal(screen.getByRole('button', { name: t('autosavestatus.returnToDraft') }));

    const report = failureReport(await openNoticeDetails());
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

      const before = server.activity;
      await releaseValidationResponse();
      await settle(before);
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
    const report = failureReport(dialog);
    expect(report).toHaveTextContent('SERVICE_UNAVAILABLE');
    // The report is the failed read's, and names the validation that was committed before it.
    expect(report).toHaveTextContent('get_editor_shell');
    expect(report).toHaveTextContent('Committed action: validate_draft');
    expect(dialog).toHaveTextContent(authoring('failure.reloadAfterCommit'));
    expect(server.writesTo('startValidation')).toHaveLength(1);
  });
});
