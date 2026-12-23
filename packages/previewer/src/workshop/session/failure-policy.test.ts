import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CryptoOperationError } from '@daoyuan/crypto/errors';
import { ClientModuleLoadError } from '@daoyuan/monitoring/client-module';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';
import { workshopFailureFingerprint } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { boundedWorkshopTavernEvidenceId } from '@daoyuan/previewer/domain/tavern-apply-rejection';
import { formatWorkshopLocalPreviewFailureDetails } from '@daoyuan/previewer/workshop/client/tavern-diagnostics';
import {
  reportWorkshopPreviewDetailFailure,
  reportWorkshopPreviewFailure,
  workshopPreviewUiFailureDetails,
} from './failure-details';

import {
  WorkshopLocalPreviewDetailCancelledError,
  WorkshopLocalPreviewDetailError,
  WorkshopTavernApplyPlanError,
  WorkshopTavernSessionTerminatedError,
  WorkshopPreviewBootstrapError,
  WorkshopPreviewWorkerActionError,
  WorkshopPreviewImportError,
  WorkshopPreviewActionSupersededError,
  WorkshopPrivateArtifactReadError,
} from '@daoyuan/previewer/workshop/client/errors';


import { translate, type Locale } from '@daoyuan/i18n/core';
import { workshopPreviewFailureMessages } from './failure-messages';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';

import { classifyWorkshopPreviewFailure } from './failure-policy';
import { presentTestPreviewMessage as presentWorkshopPreviewUiMessage } from '../../../testing/registry-presentation';

function text(result: ReturnType<typeof classifyWorkshopPreviewFailure>, locale: Locale = 'en'): string {
  return presentWorkshopPreviewUiMessage(result.ui!.error.message, locale);
}

describe('Workshop Tavern apply-plan failure presentation', () => {
  it.each([
    ['RELEASE_DOCUMENT_CLOSURE_INVALID', 'release-document-load', true, true],
    ['RELEASE_DOCUMENT_CLOSURE_INVALID', 'release-document-load', false, false],
    // The Worker sends its exception when it verified the closure itself.
    ['RELEASE_DOCUMENT_CLOSURE_INVALID', 'automatic-check', true, true],
    ['CLIENT_PROFILE_LIMIT_EXCEEDED', 'release-document-load', true, false],
  ] as const)('reports only caught document failures for %s at %s with cause %s', (code, stage, hasCause, reportable) => {
    const failure = new WorkshopPreviewWorkerActionError({
      category: 'action', code, stage: null, diagnostic: { stage },
    }, hasCause ? { cause: new TypeError('Release document fetch failed') } : undefined);
    expect(classifyWorkshopPreviewFailure(failure).report !== null).toBe(reportable);
  });

  it('retains the worker diagnostic and correlation through the import context', () => {
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    const result = classifyWorkshopPreviewFailure(new WorkshopPreviewImportError('snapshot-import',
      new WorkshopPreviewWorkerActionError({
        category: 'internal', code: 'INTERNAL', stage: null, failureId,
        diagnostic: { stage: 'automatic-check', code: 'LOCAL_PREVIEW_PROJECTION_INVALID' },
      }),
    ));
    expect(result.ui?.error).toMatchObject({
      code: 'check-engine-failed', stage: 'automatic-check', failureId,
    });
    expect(result.report?.projection).toMatchObject({ code: 'LOCAL_PREVIEW_PROJECTION_INVALID', phase: 'automatic-check' });
  });

  it.each(['snapshot-import', 'release-document-load', 'automatic-check'] as const)(
    'classifies unexpected %s failures without exposing arbitrary error codes', (stage) => {
      const cause = Object.assign(new Error('private content'), { code: 'secret-account-id' });
      const result = classifyWorkshopPreviewFailure(new WorkshopPreviewImportError(stage, cause));
      expect(result.ui?.error.stage).toBe(stage);
      expect(result.report?.projection.code).toMatch(/^[A-Z_]+_FAILED$/u);
      expect(JSON.stringify([result.ui, result.report?.projection])).not.toMatch(/private content|secret-account-id/);
    },
  );

  it('keeps superseded imports silent and session teardown UI-only', () => {
    expect(classifyWorkshopPreviewFailure(new WorkshopPreviewImportError('snapshot-import',
      new WorkshopPreviewActionSupersededError(),
    ))).toEqual({ ui: null, report: null });
    const ended = classifyWorkshopPreviewFailure(new WorkshopPreviewImportError('snapshot-import',
      new WorkshopTavernSessionTerminatedError(),
    ));
    expect(ended.ui?.error.code).toBe('session-ended');
    expect(ended.report).toBeNull();
  });
  it.each(['CRYPTO_UNAVAILABLE', 'CRYPTO_ALGORITHM_UNSUPPORTED', 'CRYPTO_OPERATION_FAILED'] as const)(
    'keeps %s distinct in directory and artifact diagnostics', (reason) => {
      const cause = new CryptoOperationError(reason, 'SHA-256', 'digest', { cause: new Error('private value') });
      for (const error of [cause, new WorkshopPreviewBootstrapError('registry-load', { registryFailureReason: reason, cause })]) {
        const result = classifyWorkshopPreviewFailure(error);
        expect(result.report?.projection.reason).toBe(reason);
        if (result.ui!.error.message.kind === 'registry') {
          expect(text(result)).toContain(reason);
        } else {
          expect(text(result)).toMatch(reason === 'CRYPTO_OPERATION_FAILED' ? /verification/i : /browser/i);
        }
        expect(text(result)).not.toMatch(/content validation failed|trust configuration mismatch|private value/iu);
      }
    },
  );

  it.each(['CRYPTO_ALGORITHM_UNSUPPORTED', 'CRYPTO_OPERATION_FAILED'] as const)(
    'presents and reports a Worker %s as verification, not as the check engine', (reason) => {
      const result = classifyWorkshopPreviewFailure(new WorkshopPreviewWorkerActionError({
        category: 'internal',
        code: 'INTERNAL',
        stage: null,
        diagnostic: { stage: 'snapshot-import', code: 'TAVERN_SNAPSHOT_IMPORT_FAILED' },
        crypto: { reason, algorithm: 'SHA-256', operation: 'digest' },
      }));
      expect(result.ui?.error).toMatchObject({
        code: 'verification-unavailable',
        retryable: reason === 'CRYPTO_OPERATION_FAILED',
      });
      expect(result.report?.projection).toMatchObject({ code: 'TAVERN_SNAPSHOT_IMPORT_FAILED', reason });
    },
  );

  it('uses the optional reason for preset guidance and retains generic historical failures', () => {
    const failure = { category: 'action', code: 'PACKAGE_SELECTION_INVALID', stage: null } as const;
    const historical = classifyWorkshopPreviewFailure(new WorkshopPreviewWorkerActionError(failure));
    expect(historical.ui?.error).toMatchObject({ code: 'check-incomplete', retryable: true });

    const current = classifyWorkshopPreviewFailure(new WorkshopPreviewWorkerActionError({
      ...failure,
      reason: 'preset-only-package',
    }));
    expect(current.ui).toMatchObject({
      target: 'action',
      error: { code: 'preset-only-package', category: 'action', retryable: false },
    });
    expect(text(current)).toBe(workshopPreviewFailureMessages.en.presetOnlyPackage);
    expect(current.report).toBeNull();
  });

  it('presents safe recognition guidance and reports the stable reason', () => {
    const result = classifyWorkshopPreviewFailure(
      new WorkshopTavernApplyPlanError(
        'plan-invalid',
        'builtin-regex-change-invalid',
      ),
    );

    expect(result.ui).toMatchObject({
      target: 'action',
      error: { code: 'tavern-plan-invalid', category: 'action' },
    });
    expect(text(result)).not.toContain("automatic check engine");
    expect(result.report?.projection.code).toBe(
      'WORKSHOP_TAVERN_APPLY_PLAN_BUILTIN_REGEX_CHANGE_INVALID',
    );
  });

  it('keeps a truncated long package ID in the copied report', () => {
    const packageId = boundedWorkshopTavernEvidenceId(`mod:pub_v1_${'a'.repeat(240)}.long`);
    const result = classifyWorkshopPreviewFailure(new WorkshopTavernApplyPlanError(
      'plan-invalid', 'package-body-state-unavailable', { subject: { packageId, entryId: null } },
    ));

    expect(packageId).toHaveLength(128);
    expect(formatWorkshopLocalPreviewFailureDetails([workshopPreviewUiFailureDetails(result.ui!.error)]))
      .toContain(`Package: ${packageId}`);
  });

  it('records a plan rejection as not submitted to Tavern', () => {
    const rejection = classifyWorkshopPreviewFailure(
      new WorkshopTavernApplyPlanError('plan-invalid', 'preserved-regex-id-mismatch'),
    );

    expect(rejection.report?.outcome).toBe('not_submitted');
    expect(classifyWorkshopPreviewFailure(new Error('unexpected')).report).not.toHaveProperty('outcome');
  });

  it.each(['en', 'zh'] as const)('keeps identifiers in the copied report and the outcome in the %s notice', (locale) => {
    const result = classifyWorkshopPreviewFailure(new WorkshopTavernApplyPlanError(
      'plan-invalid',
      'preserved-regex-id-mismatch',
      { subject: { packageId: 'dlc:daoyuan.notice', entryId: 'entry_notice' } },
    ));
    const notice = presentWorkshopPreviewUiMessage(result.ui!.error.message, locale);
    const shared = (key: keyof typeof localPreviewMessages.en, params?: Readonly<Record<string, string>>) => (
      translate(localPreviewMessages, locale, key, params)
    );

    // The overlay renders the same keys for the same rejection.
    expect(notice).toContain(shared('diagnostic.detail.tavernApplyReason.preserved-regex-id-mismatch'));
    const report = formatWorkshopLocalPreviewFailureDetails([workshopPreviewUiFailureDetails(result.ui!.error)]);
    for (const id of ['dlc:daoyuan.notice', 'entry_notice']) {
      expect(notice).not.toContain(id);
      expect(report).toContain(id);
    }
    expect(notice).toBe(translate(workshopPreviewFailureMessages, locale, 'tavernPlanRejected', {
      reason: shared('diagnostic.detail.tavernApplyReason.preserved-regex-id-mismatch'),
      next: workshopPreviewFailureMessages[locale]['tavernPlanNext.reread'],
    }));
    expect(result.ui?.error).toMatchObject({
      packageId: 'dlc:daoyuan.notice',
      entryId: 'entry_notice',
      retryable: false,
    });
  });

  it('offers a recheck only when the rejection lacked loadable evidence', () => {
    const recheck = classifyWorkshopPreviewFailure(
      new WorkshopTavernApplyPlanError('plan-invalid', 'release-document-unavailable'),
    );
    const reread = classifyWorkshopPreviewFailure(
      new WorkshopTavernApplyPlanError('plan-invalid', 'regex-ownership-ambiguous'),
    );

    expect(recheck.ui?.error).toMatchObject({ retryable: true, message: { kind: 'tavern-plan-rejection', next: 'recheck' } });
    expect(reread.ui?.error).toMatchObject({ retryable: false, message: { kind: 'tavern-plan-rejection', next: 'reread' } });
    expect(reread.report?.projection).toMatchObject({ reason: 'regex-ownership-ambiguous' });
  });

  it('keeps an unexpected plan-contract failure in the internal category', () => {
    const result = classifyWorkshopPreviewFailure(
      new WorkshopTavernApplyPlanError(
        'plan-invalid',
        'plan-contract-invalid',
      ),
    );

    expect(result.ui?.error).toMatchObject({
      code: 'check-engine-failed',
      category: 'internal',
    });
  });

  it.each([
    ['authorization-required', 'artifact-authorization-required', 'action'],
    ['temporarily-unavailable', 'artifact-unavailable', 'registry'],
    ['verification-failed', 'artifact-invalid', 'registry'],
  ] as const)(
    'presents a safe %s private artifact failure',
    (reason, code, category) => {
    const result = classifyWorkshopPreviewFailure(
      new WorkshopPrivateArtifactReadError(reason),
    );

    expect(result.ui).toMatchObject({
      target: 'action',
      error: { code, category },
    });
    expect(text(result)).not.toContain("automatic check engine");
    expect(result.report === null).toBe(reason === 'authorization-required');
  },
  );

  it('keeps an already-owned Tavern connection end local and silent', () => {
    const result = classifyWorkshopPreviewFailure(
      new WorkshopTavernSessionTerminatedError(),
    );

    expect(result.ui).toMatchObject({
      target: 'action',
      error: { code: 'session-ended' },
    });
    expect(result.report).toBeNull();
  });
});


describe('local input and download recovery', () => {
  it('keeps the Worker report reference when startup wraps its failure', () => {
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    const error = new WorkshopPreviewBootstrapError('worker-bootstrap', {
      workerFailure: { category: 'internal', code: 'INTERNAL', stage: null, failureId },
    });
    expect(classifyWorkshopPreviewFailure(error).ui?.error.failureId).toBe(failureId);
  });

  it('keeps an already reported Registry failure linked without sending a second remote event', () => {
    const failureId = 'e34c4d4a-44fe-4396-b124-946c000d6f26';
    const result = classifyWorkshopPreviewFailure(new WorkshopPreviewBootstrapError('registry-load', {
      failureId, reportedByServer: true, registryFailureReason: 'DESCRIPTOR_SOURCE_UNAVAILABLE',
    }));
    expect(result.ui).toMatchObject({ target: 'registry', error: { failureId } });
    expect(result.report).toBeNull();
    const local = classifyWorkshopPreviewFailure(new WorkshopPreviewBootstrapError('registry-load', {
      failureId, registryFailureReason: 'DESCRIPTOR_SIGNATURE_INVALID',
    }));
    expect(local.ui?.error.failureId).toBe(failureId);
    expect(local.report).not.toBeNull();
  });
  it.each([
    'LOCAL_SNAPSHOT_INVALID_UTF8',
    'LOCAL_SNAPSHOT_INVALID_JSON',
    'LOCAL_SNAPSHOT_FILE_READ_FAILED',
    'LOCAL_SNAPSHOT_CARD_INVALID',
  ] as const)('keeps %s actionable without remote reporting', (reason) => {
    const result = classifyWorkshopPreviewFailure(new WorkshopPreviewWorkerActionError({
      category: 'input', code: 'CARD_INVALID', stage: null, reason,
    }));
    // The input message names its own reason, so the UI words what to do about that file.
    expect(result.ui?.error).toMatchObject({ code: reason, message: { kind: 'input', reason } });
    expect(result.report).toBeNull();
  });

  it('names the exceeded client profile budget instead of inviting a retry', () => {
    const result = classifyWorkshopPreviewFailure(new WorkshopPreviewWorkerActionError({
      category: 'action',
      code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
      stage: null,
      diagnostic: {
        stage: 'automatic-check',
        profileViolation: { budget: 'entries', actual: 10_241, limit: 10_240 },
      },
    }));

    expect(result.ui?.error).toMatchObject({
      retryable: false,
      profileViolation: { budget: 'entries', actual: 10_241, limit: 10_240 },
      message: { kind: 'profile-limit', violation: { budget: 'entries', actual: 10_241, limit: 10_240 } },
    });
    // The numbers are interpolated into the copy, grouped.
    expect(text(result)).toContain('10,241');
    expect(text(result)).toContain('10,240');
    expect(result.report).toBeNull();
  });

  it('names the budget a refused release-document read measured', () => {
    // The shape the client fetch-plan guard produces: the closure read stopped
    // inside the release-document stage, and the numbers the port measured have
    // to survive the import context into the same copy.
    const result = classifyWorkshopPreviewFailure(new WorkshopPreviewImportError(
      'release-document-load',
      new WorkshopPreviewWorkerActionError({
        category: 'action',
        code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
        stage: null,
        diagnostic: {
          stage: 'release-document-load',
          code: 'RELEASE_DOCUMENT_LOAD_FAILED',
          profileViolation: { budget: 'releases', actual: 769, limit: 768 },
        },
      }),
    ));

    expect(result.ui?.error).toMatchObject({
      stage: 'release-document-load',
      retryable: false,
      profileViolation: { budget: 'releases', actual: 769, limit: 768 },
      message: { kind: 'profile-limit', violation: { budget: 'releases', actual: 769, limit: 768 } },
    });
    expect(text(result)).toContain('769');
  });

  it('copies the import step and Worker code of a limit that is not reported', () => {
    const failure = reportWorkshopPreviewFailure(new WorkshopPreviewImportError(
      'automatic-check',
      new WorkshopPreviewWorkerActionError({
        category: 'action', code: 'CLIENT_PROFILE_LIMIT_EXCEEDED', stage: null,
        diagnostic: { stage: 'automatic-check', profileViolation: { budget: 'entries', actual: 10_241, limit: 10_240 } },
      }),
    ), 'import_card')!;
    expect(workshopPreviewUiFailureDetails(failure.error)).toMatchObject({
      operation: 'local_preview_import_card', stage: 'automatic-check', code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
      upload: null, profileViolation: { budget: 'entries' },
    });
  });

  it('presents the exceeded budget in the active locale', () => {
    const result = classifyWorkshopPreviewFailure(new WorkshopPreviewWorkerActionError({
      category: 'action',
      code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
      stage: null,
      diagnostic: {
        stage: 'automatic-check',
        profileViolation: { budget: 'entries', actual: 10_241, limit: 10_240 },
      },
    }));
    expect(text(result, 'zh')).toBe('内容过多：内容条目数已达 10,241（上限 10,240）。请减少扩展或内容后重新检查。');
  });

  it('describes a graph-dimension overflow with countable content', () => {
    // The graph node list is what a card declaring more packages than the host
    // ceiling fills first; its name has to mean something the user can count.
    const result = classifyWorkshopPreviewFailure(new WorkshopPreviewWorkerActionError({
      category: 'action',
      code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
      stage: null,
      diagnostic: {
        stage: 'automatic-check',
        profileViolation: { budget: 'graphNodes', actual: 1_537, limit: 1_536 },
      },
    }));

    expect(result.ui?.error.message).toMatchObject({ kind: 'profile-limit', violation: { budget: 'graphNodes' } });
    expect(text(result)).toContain('1,537');
    // The budget reads as countable content, never as its internal name.
    expect(text(result)).not.toContain('graphNodes');
    expect(result.ui?.error.retryable).toBe(false);
  });

  it('states byte budgets in MiB', () => {
    const result = classifyWorkshopPreviewFailure(new WorkshopPreviewWorkerActionError({
      category: 'action',
      code: 'CLIENT_PROFILE_LIMIT_EXCEEDED',
      stage: null,
      diagnostic: {
        stage: 'release-document-load',
        profileViolation: {
          budget: 'releaseDocumentBytes',
          actual: 65 * 1_024 * 1_024,
          limit: 64 * 1_024 * 1_024,
        },
      },
    }));
    expect(text(result)).toContain('65 MiB');
    expect(text(result)).toContain('64 MiB');
  });

  it('states the resource bound and preserves its safe diagnostic', () => {
    const resourceViolation = { resource: 'local-entries', limit: 4096, actual: 4097, stage: 'json-structure' } as const;
    const result = classifyWorkshopPreviewFailure(new WorkshopPreviewWorkerActionError({
      category: 'input', code: 'CARD_INVALID', stage: null, reason: 'LOCAL_SNAPSHOT_ENTRY_LIMIT_EXCEEDED', resourceViolation,
    }));
    expect(result.ui?.error).toMatchObject({ resourceViolation, retryable: false });
    expect(text(result)).toContain('4,096');
    expect(result.report).toBeNull();
  });

  it.each([
    ['permission-denied', 'permission'],
    ['release-unavailable', "directory"],
    ['rate-limited', '12 seconds'],
    ['download-expired', 'Download again'],
  ] as const)('retains %s recovery and response diagnostics', (reason, fragment) => {
    const result = classifyWorkshopPreviewFailure(new WorkshopPrivateArtifactReadError(reason, 'capability', {
      status: 429, retryAfterMilliseconds: 12_000, failureId: '42ca120c-fc08-44f1-9654-1885ccf2fed4',
    }));
    expect(result.ui?.error).toMatchObject({ status: 429, retryAfterMilliseconds: 12_000, failureId: '42ca120c-fc08-44f1-9654-1885ccf2fed4', stage: 'capability' });
    expect(text(result)).toContain(fragment);
    expect(result.report).toBeNull();
  });
});


it('preserves HTTP correlation without duplicate reporting and still reports unreported failures', () => {
  const options = { failureId: '42ca120c-fc08-44f1-9654-1885ccf2fed4', status: 503, detail: 'http' } as const;
  const existing = classifyWorkshopPreviewFailure(new WorkshopPrivateArtifactReadError('temporarily-unavailable', 'capability', options));
  expect(existing.ui?.error.failureId).toBe(options.failureId);
  expect(existing.report).toBeNull();
  const local = new WorkshopPrivateArtifactReadError('temporarily-unavailable', 'artifact', { status: 503, detail: 'http' });
  local.failureId = options.failureId;
  expect(classifyWorkshopPreviewFailure(local).report).not.toBeNull();
});

describe('Local Preview failure reports', () => {
  let destination: ReturnType<typeof createFakeBrowserFailureReporter<SanitizedWorkshopFailure>>;
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    destination = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    setWorkshopClientRemoteReporter(destination);
  });
  afterEach(() => {
    setWorkshopClientRemoteReporter(createFakeBrowserFailureReporter('rejected'));
    vi.restoreAllMocks();
  });

  it('gives three actions that met one missing page part one group, and each its operation', () => {
    const meet = (operation: string, chunk: string) => {
      const cause = new TypeError(`Failed to fetch dynamically imported module: https://workshop.example/${chunk}.js`);
      reportWorkshopPreviewFailure(new WorkshopPreviewBootstrapError('session-module-load', {
        cause: new ClientModuleLoadError({ component: 'preview_session', reason: 'module-load-failed', cause }),
      }), operation);
    };
    meet('start', 'create-session-a1b2c3');
    meet('import_card', 'create-session-a1b2c3');
    meet('repair', 'create-session-d4e5f6');

    const failures = destination.reports.map(({ failure }) => failure);
    expect(failures.map(({ operation }) => operation))
      .toEqual(['local_preview_start', 'local_preview_import_card', 'local_preview_repair']);
    expect(new Set(failures.map((failure) => JSON.stringify(workshopFailureFingerprint(failure))))).toEqual(new Set([
      JSON.stringify(['workshop', 'component', 'preview_session', 'module-load-failed']),
    ]));
  });

  it('sends an unknown failure as itself, grouped by its own exception', () => {
    const unknown = new RangeError('Invalid array length');
    reportWorkshopPreviewFailure(unknown, 'repair');

    expect(destination.reports[0]?.error).toBe(unknown);
    expect(workshopFailureFingerprint(destination.reports[0]!.failure)[0]).toBe('{{ default }}');
  });

  it.each([
    [new RangeError('Invalid array length'), 1],
    [new WorkshopLocalPreviewDetailError('INTERNAL', { failureId: 'e34c4d4a-44fe-4396-b124-946c000d6f26' }), 1],
    [new WorkshopLocalPreviewDetailError('PREVIEW_NOT_READY'), 0],
  ] as const)('gives the panel a report to copy for a detail read that failed with %s', (error, reports) => {
    expect(reportWorkshopPreviewDetailFailure(error)).toContain('local_preview_detail');
    expect(destination.reports).toHaveLength(reports);
  });

  it('copies and reports nothing for a detail read a newer one replaced', () => {
    expect(reportWorkshopPreviewDetailFailure(new WorkshopLocalPreviewDetailCancelledError())).toBeNull();
    expect(reportWorkshopPreviewDetailFailure(new WorkshopPreviewActionSupersededError())).toBeNull();
    expect(destination.reports).toEqual([]);
  });

  it('copies the operation, stage, reason and code its event carries', () => {
    const error = new WorkshopPreviewWorkerActionError({
      category: 'resolver', code: 'RESOLVER_FAILED', stage: 'worker-runtime',
    });
    const details = workshopPreviewUiFailureDetails(reportWorkshopPreviewFailure(error, 'repair')!.error);
    const failure = destination.reports[0]!.failure;

    expect(details).toMatchObject({
      failureId: failure.failureId, operation: failure.operation, stage: failure.error.phase, code: failure.error.code,
    });
    expect(failure).toMatchObject({ operation: 'local_preview_repair', error: { phase: 'worker-runtime', code: 'RESOLVER_FAILED' } });
  });
});

describe('unsupported browser presentation', () => {
  const error = new WorkshopPreviewBootstrapError('browser-capabilities', {
    missingCapabilities: ['Worker', 'WebAssembly'],
  });

  it.each(['en', 'zh'] as const)('names the missing features in the %s notice without offering a retry', (locale) => {
    const result = classifyWorkshopPreviewFailure(error);

    expect(text(result, locale)).toContain('Worker, WebAssembly');
    expect(result.ui?.error).toMatchObject({ retryable: false, stage: 'browser-capabilities' });
  });

  it('carries the missing features into the copyable diagnostic and the report', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const failure = reportWorkshopPreviewFailure(error, 'start');
    expect(formatWorkshopLocalPreviewFailureDetails([workshopPreviewUiFailureDetails(failure!.error)]))
      .toContain('Reason: Worker:WebAssembly');

    const result = classifyWorkshopPreviewFailure(error);
    expect(result.report?.error).toBe(error);
    expect(result.report?.projection).toMatchObject({
      code: 'BROWSER_CAPABILITIES_MISSING',
      reason: 'Worker:WebAssembly',
    });
  });
});
