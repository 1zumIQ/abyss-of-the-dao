import 'server-only';

import { sql, type SQL } from 'drizzle-orm';

import {
  WORKSHOP_WORKFLOW_DISPATCH_LEASE_SECONDS,
  workshopPublicationAttempts,
  workshopRegistryPublicationRequests,
  workshopReleasePublications,
} from '@daoyuan/database/workshop/schema';

const acknowledgedHandoffInterval = sql.raw(
  `interval '${WORKSHOP_WORKFLOW_DISPATCH_LEASE_SECONDS} seconds'`,
);

/**
 * Returns the database-clock horizon of an active attempt dispatch or
 * acknowledged Workflow handoff. This is the single retry-fence expression
 * used by both projections and the locked retry mutation.
 */
export function publicationAttemptRetryAvailableAt() {
  return sql<Date | null>`(
    select max(blocker.retry_available_at)
    from (values
      (case
        when ${workshopPublicationAttempts.status} = 'pending'
          and ${workshopPublicationAttempts.dispatchLeaseExpiresAt}
            > statement_timestamp()
          then ${workshopPublicationAttempts.dispatchLeaseExpiresAt}
        else null
      end),
      (case
        when ${workshopPublicationAttempts.status} = 'pending'
          and ${workshopPublicationAttempts.workflowRunId} is not null
          and ${workshopPublicationAttempts.dispatchAcknowledgedAt}
            + ${acknowledgedHandoffInterval} > statement_timestamp()
          then ${workshopPublicationAttempts.dispatchAcknowledgedAt}
            + ${acknowledgedHandoffInterval}
        else null
      end)
    ) blocker(retry_available_at)
  )`;
}

/**
 * Returns the latest database-clock fence that must expire before a reviewer
 * may register a manual publication retry.
 */
export function publicationRetryAvailableAt() {
  // Keep this correlated reference qualified when Drizzle renders a single-table
  // selection; a bare column would bind to the inner request or attempt instead.
  const publicationId = sql`${workshopReleasePublications.releasePublicationId}`;
  return sql<string | null>`(
    select to_char(
      max(retry_blocker.retry_available_at) at time zone 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    )
    from (
      select registry_request.lease_expires_at as retry_available_at
      from ${workshopRegistryPublicationRequests} registry_request
      where registry_request.release_publication_id
        = ${publicationId}
        and registry_request.status = 'running'
        and registry_request.lease_expires_at > statement_timestamp()
      union all
      select ${publicationAttemptRetryAvailableAt()} as retry_available_at
      from ${workshopPublicationAttempts}
      where ${workshopPublicationAttempts.releasePublicationId}
        = ${publicationId}
        and ${publicationAttemptRetryAvailableAt()} is not null
    ) retry_blocker
  )`;
}

function activePublicationAttemptField<Value>(field: SQL<Value>, workflowRunId?: string) {
  return sql<Value | null>`(
    select ${field}
    from ${workshopPublicationAttempts} active_attempt
    where active_attempt.release_publication_id = ${sql`${workshopReleasePublications.releasePublicationId}`}
      and active_attempt.attempt_id = ${sql`${workshopReleasePublications.activeAttemptId}`}
      and active_attempt.generation = ${sql`${workshopReleasePublications.leaseGeneration}`}
      and active_attempt.status = 'running'
      ${workflowRunId === undefined ? sql`` : sql`and active_attempt.workflow_run_id = ${workflowRunId}`}
  )`;
}

export function publicationActiveWorkflowRunId() {
  return activePublicationAttemptField(sql<string>`active_attempt.workflow_run_id`);
}

/** Expiry of the exact running attempt, measured in the current SQL statement. */
export function publicationLeaseExpired(workflowRunId?: string) {
  return activePublicationAttemptField(
    sql<boolean>`active_attempt.lease_expires_at <= statement_timestamp()`,
    workflowRunId,
  );
}
