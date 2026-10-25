import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopWorkflowDispatchPersistence } from '@daoyuan/workflow-dispatch/server';
import {
  createDrizzlePublicationWorkflowDispatchPersistence,
} from '@/modules/publication/server/workflow-dispatch-persistence';
import {
  createDrizzleValidationWorkflowDispatchPersistence,
} from '@daoyuan/validation/server/workflow-dispatch-persistence';

/** The dispatch writes of both Workflow kinds over the Workshop database. */
export function createDrizzleWorkshopWorkflowDispatchPersistence():
WorkshopWorkflowDispatchPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    ...createDrizzleValidationWorkflowDispatchPersistence(),
    ...createDrizzlePublicationWorkflowDispatchPersistence(),
  });
}
