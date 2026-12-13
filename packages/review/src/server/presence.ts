import 'server-only';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopPackageVersionWorkflows,
  workshopPackages,
  workshopPublisherProfiles,
  workshopReviewPresence,
  workshopSubmissions,
} from '@daoyuan/database/workshop/schema';
import {
  MAX_REVIEW_PRESENCE_REVIEWERS,
  REVIEW_PRESENCE_WINDOW_SECONDS,
  reviewPresenceReviewersSchemaV1,
  reviewSubmissionIdSchema,
  reviewSubmissionPresenceSchemaV1,
  type ReviewSubmissionPresenceV1,
} from '@daoyuan/review/domain';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { and, eq, isNull, or, sql, type SQL } from 'drizzle-orm';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { allowedReviewPackageTypes, reviewFailure } from './review-access';

/** A presence row still counts while its last heartbeat is inside the window. */
const presenceIsCurrent = sql`${workshopReviewPresence.lastSeenAt}
  > now() - (${REVIEW_PRESENCE_WINDOW_SECONDS} * interval '1 second')`;

/**
 * The reviewers who have the outer query's `workshop_submissions` row open, most recently seen
 * first, as one JSON array a list query selects per row. `exceptProfileId` leaves the viewer out.
 * The subquery names its own aliases, as Drizzle leaves a single table's columns unqualified.
 */
export function presentReviewersSql(exceptProfileId?: string): SQL<unknown> {
  return sql<unknown>`coalesce((
    select json_agg(json_build_object(
      'publisherId', present.publisher_id,
      'displayName', present.last_known_display_name,
      'username', present.last_known_username
    ) order by present.last_seen_at desc, present.publisher_id)
    from (
      select reviewer.publisher_id, reviewer.last_known_display_name,
        reviewer.last_known_username, presence.last_seen_at
      from ${workshopReviewPresence} as presence
      inner join ${workshopPublisherProfiles} as reviewer
        on reviewer.profile_id = presence.reviewer_profile_id
      where presence.submission_id = ${workshopSubmissions}.submission_id
        and presence.last_seen_at
          > now() - (${REVIEW_PRESENCE_WINDOW_SECONDS} * interval '1 second')
        ${exceptProfileId === undefined
          ? sql``
          : sql`and presence.reviewer_profile_id <> ${exceptProfileId}`}
      order by presence.last_seen_at desc, reviewer.publisher_id
      limit ${MAX_REVIEW_PRESENCE_REVIEWERS}
    ) as present
  ), '[]'::json)`;
}

function decodePresentReviewers(raw: unknown) {
  return reviewPresenceReviewersSchemaV1.parse(raw);
}

/**
 * Records which reviewer has which waiting submission open. A heartbeat renews the viewer's row,
 * deletes the expired rows of that submission and of that viewer, and returns the other reviewers
 * who have it open; a submission that is no longer waiting records no one. Leaving deletes the
 * viewer's row. Both run in the viewer's mutation transaction.
 */
export function createDrizzleWorkshopReviewPresenceOperations() {
  return Object.freeze({
    renew(
      actor: WorkshopActor,
      transaction: WorkshopDatabaseTransaction,
      rawSubmissionId: unknown,
    ): Promise<ReviewSubmissionPresenceV1> {
      return runPromise(Effect.gen(function* () {
        const submissionId = reviewSubmissionIdSchema.parse(rawSubmissionId);
        const [submission] = yield* awaitPort(transaction.select({
          packageRecordId: workshopSubmissions.packageRecordId,
          packageType: workshopPackages.type,
          workflowStatus: workshopPackageVersionWorkflows.status,
        }).from(workshopSubmissions).innerJoin(
          workshopPackages,
          eq(workshopPackages.packageRecordId, workshopSubmissions.packageRecordId),
        ).innerJoin(
          workshopPackageVersionWorkflows,
          and(
            eq(workshopPackageVersionWorkflows.workItemId, workshopSubmissions.workItemId),
            eq(workshopPackageVersionWorkflows.packageRecordId, workshopSubmissions.packageRecordId),
          ),
        ).where(and(
          eq(workshopSubmissions.submissionId, submissionId),
          isNull(workshopPackages.deletedAt),
        )));
        if (!submission || !allowedReviewPackageTypes(actor).includes(submission.packageType)) {
          throw reviewFailure('SUBMISSION_NOT_FOUND');
        }

        yield* awaitPort(transaction.delete(workshopReviewPresence).where(and(
          sql`not (${presenceIsCurrent})`,
          or(
            eq(workshopReviewPresence.submissionId, submissionId),
            eq(workshopReviewPresence.reviewerProfileId, actor.profileId),
          ),
        )));
        if (submission.workflowStatus !== 'awaiting_review') {
          yield* leaveSubmission(actor, transaction, submissionId);
          return reviewSubmissionPresenceSchemaV1.parse({ others: [] });
        }
        yield* awaitPort(transaction.insert(workshopReviewPresence).values({
          submissionId,
          packageRecordId: submission.packageRecordId,
          reviewerProfileId: actor.profileId,
        }).onConflictDoUpdate({
          target: [workshopReviewPresence.submissionId, workshopReviewPresence.reviewerProfileId],
          // The guard stamps the database's time on every heartbeat.
          set: { lastSeenAt: sql`now()` },
        }));
        const [row] = yield* awaitPort(transaction.select({
          others: presentReviewersSql(actor.profileId),
        }).from(workshopSubmissions).where(eq(workshopSubmissions.submissionId, submissionId)));
        return reviewSubmissionPresenceSchemaV1.parse({
          others: decodePresentReviewers(row?.others ?? []),
        });
      }));
    },

    leave(
      actor: WorkshopActor,
      transaction: WorkshopDatabaseTransaction,
      rawSubmissionId: unknown,
    ): Promise<void> {
      return runPromise(Effect.gen(function* () {
        yield* leaveSubmission(actor, transaction, reviewSubmissionIdSchema.parse(rawSubmissionId));
      }));
    },
  });
}

const leaveSubmission = Effect.fn('review.leave-submission')(function* (
  actor: WorkshopActor,
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
): Effect.fn.Return<void, unknown> {
  yield* awaitPort(transaction.delete(workshopReviewPresence).where(and(
    eq(workshopReviewPresence.submissionId, submissionId),
    eq(workshopReviewPresence.reviewerProfileId, actor.profileId),
  )));
});
