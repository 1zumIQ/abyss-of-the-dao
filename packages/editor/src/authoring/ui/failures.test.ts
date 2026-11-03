import { describe, expect, it } from 'vitest';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';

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
    )).toEqual({
      failureId, code: 'SERVICE_UNAVAILABLE', operation: 'delete_unpublished_package',
      stage: 'rejected', httpStatus: 503, outcome: 'unconfirmed',
    });
    expect(workshopAuthoringFailureDetails(
      new DraftMutationRequestError('offline', true), 'create_next_version',
    )).toMatchObject({ stage: 'transport', httpStatus: null, outcome: 'unconfirmed' });
    expect(workshopAuthoringFailureDetails(
      new WorkshopAuthoringApiError(422, 'INVALID_REQUEST', 'invalid', failureId), 'create_draft_entry',
    )).toMatchObject({ failureId, stage: 'rejected', httpStatus: 422, outcome: 'rejected' });
    expect(workshopAuthoringFailureDetails(new DraftRevisionConflictError(undefined, failureId), 'draft_save'))
      .toMatchObject({ failureId, code: 'DRAFT_REVISION_CONFLICT', httpStatus: 409, outcome: 'rejected' });
  });

  it('records a locally expired upload intent as not sent', () => {
    const expired = new WorkshopAuthoringApiError(410, 'UPLOAD_INTENT_EXPIRED', 'expired', null, null, undefined, 'not-sent');
    expect(workshopAuthoringFailureDetails(expired, 'normalize_image_upload'))
      .toMatchObject({ code: 'UPLOAD_INTENT_EXPIRED', stage: 'not-sent', httpStatus: null, outcome: 'not_sent' });
  });

  it('reports a committed action whose refresh failed as committed, not unknown', () => {
    expect(workshopAuthoringFailureDetails(new DraftStructuralReloadError(), 'attach_image'))
      .toMatchObject({ code: 'DRAFT_RELOAD_REQUIRED', stage: 'refresh', outcome: 'committed' });
  });

  it('gives a failed read its stage without a state outcome', () => {
    expect(workshopAuthoringFailureDetails(
      new WorkshopDataError('http', 'down', 503, 'SERVICE_UNAVAILABLE', null, failureId), 'read_draft_entry',
    )).toMatchObject({ failureId, stage: 'rejected', httpStatus: 503, outcome: null });
  });

  it('keeps local validation and stale-editor checks as plain messages', () => {
    expect(workshopAuthoringFailureDetails(new WorkshopAuthoringValidationError('IMAGE_EMPTY', 'fix it'), 'create_draft_entry')).toBeNull();
    expect(workshopAuthoringFailureDetails(new DraftMutationObservationError('DRAFT_SAVE_PENDING'), 'draft_save')).toBeNull();
    expect(workshopAuthoringFailureDetails(new Error('unexpected'), 'draft_save')).toBeNull();
  });
});

describe('authoring failure copy', () => {
  it.each([
    ['IMAGE_EMPTY', /must not be empty/u, /不能为空/u],
    ['IMAGE_TOO_LARGE', /10 MiB/u, /10 MiB/u],
    ['IMAGE_TYPE_UNSUPPORTED', /Only JPEG, PNG, and WebP/u, /仅支持 JPEG、PNG 和 WebP/u],
    ['IMAGE_DIMENSIONS_UNREADABLE', /dimensions could not be read/u, /无法读取图片尺寸/u],
    ['IMAGE_EDGE_TOO_LARGE', /8192 pixels/u, /8192 像素/u],
    ['IMAGE_PIXEL_COUNT_TOO_LARGE', /40000000 total pixels/u, /40000000/u],
    ['IMAGE_METADATA_INVALID', /metadata does not meet/u, /尺寸信息不符合/u],
  ] as const)('retains English diagnostics and localized guidance for %s', (code, en, zh) => {
    const error = new WorkshopAuthoringValidationError(code);
    expect(error.message).toMatch(en);
    expect(presentWorkshopAuthoringFailure(error, undefined, 'en')).toMatch(en);
    expect(presentWorkshopAuthoringFailure(error, undefined, 'zh')).toMatch(zh);
  });

  it.each([
    ['workflow_start_failed', /start/iu, /启动/u],
    ['runner_input_invalid', /input/iu, /输入/u],
    ['ruleset_integrity_failed', /rules/iu, /规则/u],
    ['rule_execution_failed', /complete/iu, /完成/u],
    ['rule_execution_timed_out', /too long/iu, /超时/u],
  ] as const)('localizes validation execution code %s without concatenating diagnostics', (code, en, zh) => {
    expect(presentAuthoringValidationFailure(code, 'en')).toMatch(en);
    expect(presentAuthoringValidationFailure(code, 'zh')).toMatch(zh);
    expect(presentAuthoringValidationFailure(code, 'zh')).not.toContain(code);
  });

  it.each(['future_execution_failure', 'constructor', '__proto__'])('gives unknown validation code %s localized fallback guidance', (code) => {
    expect(presentAuthoringValidationFailure(code, 'en')).toMatch(/validation check could not complete/iu);
    expect(presentAuthoringValidationFailure(code, 'zh')).toMatch(/校验未能完成/u);
    expect(presentAuthoringValidationFailure(code, 'zh')).not.toContain(code);
  });

  it('uses the shared mutation-failure catalogue in both locales', () => {
    const conflict = new WorkshopAuthoringApiError(409, 'STATE_CHANGED', 'changed');
    expect(presentWorkshopAuthoringFailure(conflict, 'fallback', 'en')).toBe('The server state has changed. Reload and retry.');
    expect(presentWorkshopAuthoringFailure(conflict, 'fallback', 'zh')).toBe('服务器状态已变化，请重新加载后重试。');
    expect(presentWorkshopAuthoringFailure(new WorkshopAuthoringApiError(401, 'UNAUTHENTICATED', 'expired'), 'fallback', 'en'))
      .toMatch(/session has expired/i);
    expect(presentWorkshopAuthoringFailure(new WorkshopAuthoringApiError(418, 'UNKNOWN', 'teapot'), 'fallback', 'en'))
      .toBe('fallback');
  });

  it('never implies a safe new attempt when the write may have completed', () => {
    expect(presentWorkshopAuthoringFailure(new DraftMutationRequestError('lost', true, null, null, undefined, 503), 'fallback', 'en'))
      .toMatch(/could not confirm whether this completed/i);
  });

  it('localizes typed image validation codes without exposing diagnostic prose', () => {
    const error = new WorkshopAuthoringValidationError('IMAGE_TOO_LARGE', 'private diagnostic prose');
    expect(presentWorkshopAuthoringFailure(error, 'fallback', 'en')).toBe('The image file must not exceed 10 MiB.');
    expect(presentWorkshopAuthoringFailure(error, 'fallback', 'zh')).toBe('图片文件不能超过 10 MiB。');
    expect(presentWorkshopAuthoringFailure(new WorkshopAuthoringApiError(410, 'UPLOAD_INTENT_EXPIRED', 'private'), 'fallback', 'zh'))
      .toBe('此次上传已过期，请重新选择图片后重试。');
    expect(presentWorkshopAuthoringFailure(new WorkshopAuthoringApiError(400, 'FUTURE_IMAGE_CODE', 'private'), 'safe fallback', 'zh'))
      .toBe('safe fallback');
  });
});
