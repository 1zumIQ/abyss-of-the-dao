import 'server-only';

import { createWorkshopCleanupOutboxReconciler } from '@daoyuan/database/workshop/cleanup-outbox/reconciliation';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import {
  projectWorkshopCleanupQueueFailure,
  sendWorkshopCleanupQueueMessage,
} from '#workshop/provider/cleanup-queues';
import { withWorkshopDb } from '@/platform/database';

/** Configured reconciliation; request-side handoffs do not import this maintenance leaf. */
export const reconcileWorkshopCleanupOutbox = createWorkshopCleanupOutboxReconciler({
  withDatabase: withWorkshopDb,
  sendMessage: sendWorkshopCleanupQueueMessage,
  projectFailure: projectWorkshopCleanupQueueFailure,
  reportFailure: reportWorkshopFailure,
});
