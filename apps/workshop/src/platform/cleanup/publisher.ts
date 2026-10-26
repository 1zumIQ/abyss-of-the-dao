import 'server-only';

import { createWorkshopCleanupOutboxPublisher } from '@daoyuan/database/workshop/cleanup-outbox/publisher';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import {
  projectWorkshopCleanupQueueFailure,
  sendWorkshopCleanupQueueMessage,
} from '#workshop/provider/cleanup-queues';
import { deferWorkshopTask } from '#workshop/provider/request-lifecycle';
import { withWorkshopDb } from '@/platform/database';

/** Configured request-side handoff; Database owns the durable delivery lifecycle. */
export const { defer: deferWorkshopCleanupOutbox } = createWorkshopCleanupOutboxPublisher({
  withDatabase: withWorkshopDb,
  sendMessage: sendWorkshopCleanupQueueMessage,
  deferTask: deferWorkshopTask,
  projectFailure: projectWorkshopCleanupQueueFailure,
  reportFailure: reportWorkshopFailure,
});
