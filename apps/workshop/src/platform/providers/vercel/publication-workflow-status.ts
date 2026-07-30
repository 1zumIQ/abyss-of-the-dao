import 'server-only';

import { getRun } from 'workflow/api';

import type {
  PublicationCleanupWorkflowStatusPort,
} from '@/modules/publication/server/cleanup-service';

export const workshopPublicationWorkflowStatus:
PublicationCleanupWorkflowStatusPort = Object.freeze({
  async readStatus(workflowRunId) {
    return getRun(workflowRunId).status;
  },
});
