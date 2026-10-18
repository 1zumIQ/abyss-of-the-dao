import 'server-only';

import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import type {
  WorkshopReviewRequestService,
} from '@/modules/review/server/request-service';
import {
  createWorkshopReviewOperationalRuntime,
} from '@/modules/review/server/operational-runtime';
import type {
  WorkshopDatabaseTransaction,
} from '@/platform/database/server/client';

import { createDraftFromRejectedSubmission } from './rejected-revision';

let runtime: WorkshopReviewRequestService | undefined;

export function getWorkshopReviewOperationalRequestService(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
): WorkshopReviewRequestService {
  runtime ??= createWorkshopReviewOperationalRuntime(
    createDraftFromRejectedSubmission,
    requestIdentity,
  );
  return runtime;
}
