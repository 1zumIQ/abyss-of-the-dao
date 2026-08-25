import 'server-only';

import { sql } from 'drizzle-orm';

import {
  workshopPublicationAttempts,
  workshopRegistryPublicationRequests,
  workshopReleasePublications,
} from '@/platform/database/schema';

/**
 * Returns the latest database-clock fence that must expire before a reviewer
 * may register a manual publication retry.
 */
export function publicationRetryAvailableAt() {
  return sql<string | null>`(
    select to_char(
      max(retry_blocker.retry_available_at) at time zone 'UTC',
      'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
    )
    from (
      select registry_request.lease_expires_at as retry_available_at
      from ${workshopRegistryPublicationRequests} registry_request
      where registry_request.release_publication_id
        = ${workshopReleasePublications.releasePublicationId}
        and registry_request.status = 'running'
        and registry_request.lease_expires_at > statement_timestamp()
      union all
      select dispatch_attempt.dispatch_lease_expires_at as retry_available_at
      from ${workshopPublicationAttempts} dispatch_attempt
      where dispatch_attempt.release_publication_id
        = ${workshopReleasePublications.releasePublicationId}
        and dispatch_attempt.status = 'pending'
        and dispatch_attempt.dispatch_lease_expires_at > statement_timestamp()
    ) retry_blocker
  )`;
}
