import 'server-only';

import { createCommittedPublicationWorkflowStarter } from '@daoyuan/publication/server/workflow-start';
import { getWorkshopWorkflowDispatchService } from '@/platform/workflow-dispatch/runtime';

export const startCommittedPublicationWorkflow = createCommittedPublicationWorkflowStarter(
  getWorkshopWorkflowDispatchService,
);
