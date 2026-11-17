import 'server-only';

import { env } from 'cloudflare:workers';

import {
  publicationWorkflowRunIdSchema,
} from '@daoyuan/publication/domain/shared';
import type {
  PublicationCleanupWorkflowStatus,
  PublicationCleanupWorkflowStatusPort,
} from '@daoyuan/publication/server/cleanup-service';

const CLEANUP_STATUS_BY_WORKFLOW_STATUS = Object.freeze({
  queued: 'pending',
  waiting: 'pending',
  running: 'running',
  paused: 'running',
  waitingForPause: 'running',
  rollingBack: 'running',
  complete: 'completed',
  errored: 'failed',
  terminated: 'cancelled',
} as const satisfies Readonly<Record<
  Exclude<InstanceStatus['status'], 'unknown'>,
  Exclude<PublicationCleanupWorkflowStatus, 'unknown'>
>>);

export const workshopPublicationWorkflowStatus:
PublicationCleanupWorkflowStatusPort = Object.freeze({
  async readStatus(rawWorkflowRunId) {
    const workflowRunId = publicationWorkflowRunIdSchema.parse(rawWorkflowRunId);
    const instance = await env.WORKSHOP_PUBLICATION_WORKFLOW.get(workflowRunId);
    const status = await instance.status();
    if (status.status === 'unknown') return 'unknown';
    return CLEANUP_STATUS_BY_WORKFLOW_STATUS[status.status];
  },
});
