import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import type {
  WorkshopReviewRequestService,
} from '@/modules/review/server/request-service';
import {
  createWorkshopReviewRuntime,
} from '@/modules/review/server/runtime';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import { createDraftFromRejectedSubmission } from './rejected-revision';

let runtime: WorkshopReviewRequestService | undefined;

/**
 * Composes the review runtime with the authoring-owned rejected-revision
 * capability without making review depend on authoring's server adapter.
 */
export function getWorkshopReviewRequestService(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopReviewRequestService {
  runtime ??= createWorkshopReviewRuntime(
    createDraftFromRejectedSubmission,
    requestIdentity,
  );
  return runtime;
}
