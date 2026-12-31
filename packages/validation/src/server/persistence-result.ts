import 'server-only';

import {
  WorkshopValidationError,
  type WorkshopValidationErrorCode,
} from '@daoyuan/validation/domain';

import type { ValidationPersistenceResult } from './persistence';

const failureMessages: Readonly<Record<WorkshopValidationErrorCode, string>> = {
  DRAFT_NOT_FOUND: 'The requested Workshop draft does not exist',
  DRAFT_NOT_EDITABLE: 'The requested Workshop draft is not editable',
  DRAFT_REVISION_CONFLICT: 'The Workshop draft revision is stale',
  VALIDATION_RUN_NOT_FOUND: 'The requested Workshop validation run does not exist',
  SOURCE_BINDING_INVALID: 'The Workshop draft asset sources are inconsistent',
  CATALOG_SNAPSHOT_FAILED: 'The trusted Workshop catalog could not be frozen',
  VALIDATION_INFRASTRUCTURE_FAILED: 'Workshop validation could not complete',
  VALIDATION_SNAPSHOT_QUOTA_EXCEEDED:
    'The Workshop editable draft validation snapshot quota would be exceeded',
  VALIDATION_BLOCKED: 'The Workshop submission is blocked by validation findings',
  VALIDATION_RUN_STALE: 'The Workshop validation run is no longer current',
  SUBMISSION_CONFLICT: 'The Workshop submission conflicts with current package state',
  MUTABLE_DRAFT_QUOTA_EXCEEDED:
    'The publisher unpublished content quota would be exceeded',
};

export const failure = <Value = never>(
  code: WorkshopValidationErrorCode,
  cause?: unknown,
): ValidationPersistenceResult<Value> => ({
  ok: false, code, ...(cause === undefined ? {} : { cause }),
});

export function success<Value>(value: Value): ValidationPersistenceResult<Value> {
  return { ok: true, value };
}

export function unwrapValidationPersistenceResult<Value>(
  result: ValidationPersistenceResult<Value>,
): Value {
  if (result.ok) return result.value;
  throw new WorkshopValidationError(result.code, failureMessages[result.code], { cause: result.cause });
}
