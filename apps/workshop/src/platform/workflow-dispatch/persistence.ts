import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopWorkflowDispatchPersistence } from '@daoyuan/workflow-dispatch/server';
import {
  createDrizzlePublicationWorkflowDispatchPersistence,
} from '@daoyuan/publication/server/workflow-dispatch-persistence';
import {
  createDrizzleScriptReviewWorkflowDispatchPersistence,
} from '@daoyuan/script-review/server/workflow-dispatch-persistence';
import {
  createDrizzleValidationWorkflowDispatchPersistence,
} from '@daoyuan/validation/server/workflow-dispatch-persistence';

/** The dispatch writes of every Workflow kind over the Workshop database. */
export function createDrizzleWorkshopWorkflowDispatchPersistence():
WorkshopWorkflowDispatchPersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    ...createDrizzleValidationWorkflowDispatchPersistence(),
    ...createDrizzlePublicationWorkflowDispatchPersistence(),
    ...createDrizzleScriptReviewWorkflowDispatchPersistence(),
  });
}
