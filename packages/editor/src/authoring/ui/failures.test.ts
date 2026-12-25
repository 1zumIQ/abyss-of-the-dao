import { translate } from '@daoyuan/i18n/core';
import { WORKSHOP_RAW_IMAGE_MAX_BYTES } from '@daoyuan/domain/assets';
import { messages } from './messages';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';

import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';
import { sanitizeWorkshopSentryEvent } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { formatWorkshopFailureDetails } from '@daoyuan/workshop-observability/support';

import { authoring, requestData } from './api/request';

import {
  DraftMutationObservationError,
  DraftMutationRequestError,
  DraftRevisionConflictError,
  DraftStructuralReloadError,
  presentWorkshopAuthoringFailure,
  presentAuthoringValidationFailure,
  WorkshopAuthoringApiError,
  WorkshopAuthoringValidationError,
  workshopAuthoringFailureDetails,
} from './failures';

const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';

describe('authoring failure details', () => {
  it('keeps an unconfirmed write distinct from a rejection', () => {
    expect(workshopAuthoringFailureDetails(
      new DraftMutationRequestError('lost', true, failureId, 'SERVICE_UNAVAILABLE', undefined, 503),
      'delete_unpublished_package',
    )).toMatchObject({
      failureId, code: 'SERVICE_UNAVAILABLE', operation: 'delete_unpublished_package',
      stage: 'rejected', httpStatus: 503, outcome: 'unknown',
    });
    expect(workshopAuthoringFailureDetails(
      new DraftMutationRequestError('offline', true), 'create_next_version',
    )).toMatchObject({ stage: 'transport', reason: 'request-failed', httpStatus: undefined, outcome: 'unknown' });
    expect(workshopAuthoringFailureDetails(
      new WorkshopAuthoringApiError(422, 'INVALID_REQUEST', 'invalid', failureId), 'create_draft_entry',
    )).toMatchObject({ failureId, stage: 'rejected', httpStatus: 422, outcome: 'rejected' });
    expect(workshopAuthoringFailureDetails(new DraftRevisionConflictError(undefined, failureId, undefined, 409), 'draft_save'))
      .toMatchObject({ failureId, code: 'DRAFT_REVISION_CONFLICT', httpStatus: 409, outcome: 'rejected' });
  });

  it('records a locally expired upload intent as not sent', () => {
    const expired = new WorkshopAuthoringApiError(410, 'UPLOAD_INTENT_EXPIRED', 'expired', null, null, undefined, 'not-sent');
    expect(workshopAuthoringFailureDetails(expired, 'normalize_image_upload'))
      .toMatchObject({ code: 'UPLOAD_INTENT_EXPIRED', stage: 'not-sent', httpStatus: undefined, outcome: 'not_submitted' });
  });

  it('reports a committed action whose refresh failed as committed, not unknown', () => {
    expect(workshopAuthoringFailureDetails(new DraftStructuralReloadError(), 'attach_image'))
      .toMatchObject({ code: 'DRAFT_RELOAD_REQUIRED', stage: 'refresh', outcome: 'committed' });
  });

  it('gives a failed read its stage without a state outcome', () => {
    expect(workshopAuthoringFailureDetails(
      new WorkshopDataError('http-status', 'down', 503, 'SERVICE_UNAVAILABLE', null, failureId), 'read_draft_entry',
    )).toMatchObject({ failureId, stage: 'rejected', httpStatus: 503, outcome: undefined });
  });

  it('keeps local validation and stale-editor checks as plain messages', () => {
    expect(workshopAuthoringFailureDetails(new WorkshopAuthoringValidationError('IMAGE_EMPTY', 'fix it'), 'create_draft_entry')).toBeNull();
    expect(workshopAuthoringFailureDetails(new DraftMutationObservationError('DRAFT_SAVE_PENDING'), 'draft_save')).toBeNull();
    expect(workshopAuthoringFailureDetails(new Error('unexpected'), 'draft_save')).toBeNull();
  });
});

describe('authoring failure send', () => {
  const rayId = '8f3a1b2c3d4e5f60-NRT';

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function installReporter() {
    vi.stubGlobal('window', {
      location: { origin: 'https://daoyuan.example', href: 'https://daoyuan.example/workshop/editor' },
    });
    const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    setWorkshopClientRemoteReporter(reporter);
    return reporter;
  }

  async function rejectedRequest(response: Response): Promise<unknown> {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response));
    return requestData('/workshop/api/drafts/draft/entries', z.unknown(), authoring('create_entry'), { method: 'POST' })
      .then(() => { throw new Error('expected a rejection'); }, (error: unknown) => error);
  }

  it('sends a server failure under the server failure ID and Ray ID its copied report shows', async () => {
    const reporter = installReporter();
    const error = await rejectedRequest(new Response(JSON.stringify({
      schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'private server detail' },
    }), { status: 503, headers: { 'X-DaoYuan-Failure-Id': failureId, 'cf-ray': rayId } }));
    const details = workshopAuthoringFailureDetails(error, 'create_draft_entry');
    const report = formatWorkshopFailureDetails(details ?? {});

    expect(report).toContain(`Diagnostic ID: ${failureId}`);
    expect(report).toContain(`Ray ID: ${rayId}`);
    expect(report).not.toContain('private server detail');
    await expect(details?.upload?.()).resolves.toBe('sent');
    expect(reporter.reports.at(-1)?.failure).toMatchObject({
      failureId, subsystem: 'authoring', operation: 'create_entry',
      endpoint: '/workshop/api/drafts/draft/entries', requestId: rayId,
    });
  });

  it('keeps a rejection the request client does not report copy-only', async () => {
    const reporter = installReporter();
    const error = await rejectedRequest(new Response(JSON.stringify({
      schemaVersion: 1, data: { code: 'ENTRY_CONTENT_INVALID', message: 'private server detail' },
    }), { status: 422, headers: { 'X-DaoYuan-Failure-Id': failureId, 'cf-ray': rayId } }));
    const details = workshopAuthoringFailureDetails(error, 'create_draft_entry');

    expect(formatWorkshopFailureDetails(details ?? {})).toContain('Error: WorkshopAuthoringApiError');
    expect(details).toMatchObject({ failureId, upload: null });
    expect(reporter.reports).toEqual([]);
  });

  it('keeps one browser reference and send for a failure without a server ID', async () => {
    const reporter = installReporter();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('private network detail')));
    const error = await requestData('/workshop/api/drafts/draft/entries', z.unknown(), authoring('create_entry'), { method: 'POST' })
      .then(() => { throw new Error('expected a rejection'); }, (rejection: unknown) => rejection);
    const details = workshopAuthoringFailureDetails(error, 'create_draft_entry');

    expect(details?.failureId).toMatch(/^[0-9a-f-]{36}$/u);
    expect(workshopAuthoringFailureDetails(error, 'create_draft_entry')?.upload).toBe(details?.upload);
    await details?.upload?.();
    expect(reporter.reports.at(-1)?.failure).toMatchObject({
      failureId: details?.failureId, subsystem: 'authoring', operation: 'create_entry',
    });
  });

  it.each(['GET', 'PUT'])('copies the operation, stage, reason and outcome the event of a failed %s carries', async (method) => {
    const reporter = installReporter();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('private network detail')));
    const error = await requestData('/workshop/api/drafts/draft/basic', z.unknown(), authoring(method === 'GET' ? 'get_editor_basic' : 'updateBasic'), { method })
      .then(() => { throw new Error('expected a rejection'); }, (rejection: unknown) => rejection);
    const { operation, stage, reason, outcome } = workshopAuthoringFailureDetails(error, 'draft_save')!;
    const event = sanitizeWorkshopSentryEvent({ type: undefined, extra: { failure: reporter.reports.at(-1)?.failure } }, {});

    expect({ operation, stage, reason, outcome }).toEqual({
      operation: event?.tags?.['daoyuan.operation'],
      stage: event?.tags?.['daoyuan.stage'],
      reason: event?.tags?.['daoyuan.reason'],
      outcome: event?.tags?.['daoyuan.outcome'],
    });
    expect(operation).toBe(method === 'GET' ? 'get_editor_basic' : 'updateBasic');
    expect(outcome).toBe(method === 'GET' ? undefined : 'unknown');
  });

  it('keeps a failure no client filed copy-only, without an ID that would resolve to nothing', () => {
    const details = workshopAuthoringFailureDetails(new DraftMutationRequestError('interrupted', true), 'normalize_image_upload');

    expect(details?.failureId).toBeNull();
    expect(details?.upload).toBeNull();
  });

  it('offers no send for a committed action whose refresh failed', () => {
    expect(workshopAuthoringFailureDetails(new DraftStructuralReloadError(), 'attach_image')?.upload).toBeNull();
  });
});

describe('authoring failure copy', () => {
  it.each([
    ['IMAGE_EMPTY', 'failure.imageEmpty'],
    ['IMAGE_TOO_LARGE', 'failure.imageTooLarge'],
    ['IMAGE_CONTENT_UNSUPPORTED', 'failure.imageContentUnsupported'],
    ['IMAGE_UNREADABLE', 'failure.imageUnreadable'],
  ] as const)('retains English diagnostics and localized guidance for %s', (code, key) => {
    const error = new WorkshopAuthoringValidationError(code);
    const params = { value1: WORKSHOP_RAW_IMAGE_MAX_BYTES / (1024 * 1024) };
    expect(error.message).toBe(translate(messages, 'en', key, params));
    for (const locale of ['en', 'zh'] as const) {
      expect(presentWorkshopAuthoringFailure(error, undefined, locale)).toBe(translate(messages, locale, key, params));
    }
  });

  it.each([
    ['workflow_start_failed', 'failure.validationWorkflowStart'],
    ['runner_input_invalid', 'failure.validationRunnerInput'],
    ['ruleset_integrity_failed', 'failure.validationRulesetIntegrity'],
    ['rule_execution_failed', 'failure.validationRuleExecution'],
    ['rule_execution_timed_out', 'failure.validationRuleTimedOut'],
  ] as const)('localizes validation execution code %s without concatenating diagnostics', (code, key) => {
    for (const locale of ['en', 'zh'] as const) {
      expect(presentAuthoringValidationFailure(code, locale)).toBe(messages[locale][key]);
    }
  });

  it.each(['future_execution_failure', 'constructor', '__proto__'])('gives unknown validation code %s localized fallback guidance', (code) => {
    expect(presentAuthoringValidationFailure(code, 'en')).toMatch(/check couldn’t complete/iu);
    expect(presentAuthoringValidationFailure(code, 'zh')).toMatch(/校验未完成/u);
    expect(presentAuthoringValidationFailure(code, 'zh')).not.toContain(code);
  });

  it('uses the shared mutation-failure catalogue in both locales', () => {
    const conflict = new WorkshopAuthoringApiError(409, 'STATE_CHANGED', 'changed');
    expect(presentWorkshopAuthoringFailure(conflict, 'fallback', 'en')).toBe('Server state changed. Reload and retry.');
    expect(presentWorkshopAuthoringFailure(conflict, 'fallback', 'zh')).toBe('服务器状态已变化，请刷新后重试。');
    expect(presentWorkshopAuthoringFailure(new WorkshopAuthoringApiError(401, 'UNAUTHENTICATED', 'expired'), 'fallback', 'en'))
      .toMatch(/session expired/i);
    expect(presentWorkshopAuthoringFailure(new WorkshopAuthoringApiError(418, 'UNKNOWN', 'teapot'), 'fallback', 'en'))
      .toBe('fallback');
  });

  it('never implies a safe new attempt when the write may have completed', () => {
    expect(presentWorkshopAuthoringFailure(new DraftMutationRequestError('lost', true, null, null, undefined, 503), 'fallback', 'en'))
      .toMatch(/couldn’t confirm the result/i);
  });

  it.each(['en', 'zh'] as const)('shows the entry budget for oversized uploads in %s', (locale) => {
    const error = new WorkshopAuthoringApiError(413, 'ENTRY_CONTENT_SIZE_EXCEEDED', 'private');
    expect(presentWorkshopAuthoringFailure(error, 'fallback', locale)).toContain('6 MiB');
  });

  // A mismatch can now only come from a stale page or a hand-made request, so it says to reload, not "unsupported type".
  it.each(['en', 'zh'] as const)('tells a signature mismatch apart from an unsupported type in %s', (locale) => {
    const mismatch = presentWorkshopAuthoringFailure(new WorkshopAuthoringApiError(415, 'SOURCE_MEDIA_TYPE_MISMATCH', 'private'), 'fallback', locale);
    expect(mismatch).toBe(messages[locale]['failure.imageTypeMismatch']);
    expect(mismatch).not.toBe(presentWorkshopAuthoringFailure(new WorkshopAuthoringApiError(415, 'SOURCE_MEDIA_TYPE_UNSUPPORTED', 'private'), 'fallback', locale));
  });

  it('localizes typed image validation codes without exposing diagnostic prose', () => {
    const error = new WorkshopAuthoringValidationError('IMAGE_TOO_LARGE', 'private diagnostic prose');
    expect(presentWorkshopAuthoringFailure(error, 'fallback', 'en')).toBe('Images can be up to 10 MiB.');
    expect(presentWorkshopAuthoringFailure(error, 'fallback', 'zh')).toBe('图片不能超过 10 MiB。');
    expect(presentWorkshopAuthoringFailure(new WorkshopAuthoringApiError(410, 'UPLOAD_INTENT_EXPIRED', 'private'), 'fallback', 'zh'))
      .toBe('上传已过期，请重新选择图片。');
    expect(presentWorkshopAuthoringFailure(new WorkshopAuthoringApiError(400, 'FUTURE_IMAGE_CODE', 'private'), 'safe fallback', 'zh'))
      .toBe('safe fallback');
  });
});
