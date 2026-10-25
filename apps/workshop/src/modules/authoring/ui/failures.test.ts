import { describe, expect, it } from 'vitest';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';

import {
  DraftMutationObservationError,
  DraftMutationRequestError,
  DraftRevisionConflictError,
  DraftStructuralReloadError,
  presentWorkshopAuthoringFailure,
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
    expect(workshopAuthoringFailureDetails(new WorkshopAuthoringValidationError('fix it'), 'create_draft_entry')).toBeNull();
    expect(workshopAuthoringFailureDetails(new DraftMutationObservationError('DRAFT_SAVE_PENDING'), 'draft_save')).toBeNull();
    expect(workshopAuthoringFailureDetails(new Error('unexpected'), 'draft_save')).toBeNull();
  });
});

describe('authoring failure copy', () => {
  it('keeps authoring terms for shared failure classes in both locales', () => {
    const conflict = new WorkshopAuthoringApiError(409, 'STATE_CHANGED', 'changed');
    expect(presentWorkshopAuthoringFailure(conflict, 'fallback', 'en')).toBe('The content has changed. Reload and try again.');
    expect(presentWorkshopAuthoringFailure(conflict, 'fallback', 'zh')).toBe('内容已变化，请重新加载后重试。');
    expect(presentWorkshopAuthoringFailure(new WorkshopAuthoringApiError(401, 'UNAUTHENTICATED', 'expired'), 'fallback', 'en'))
      .toMatch(/session has expired/i);
    expect(presentWorkshopAuthoringFailure(new WorkshopAuthoringApiError(418, 'UNKNOWN', 'teapot'), 'fallback', 'en'))
      .toBe('fallback');
  });

  it('never implies a safe new attempt when the write may have completed', () => {
    expect(presentWorkshopAuthoringFailure(new DraftMutationRequestError('lost', true, null, null, undefined, 503), 'fallback', 'en'))
      .toMatch(/could not confirm whether this completed/i);
  });
});
