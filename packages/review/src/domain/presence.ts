import * as z from 'zod';

import { workshopPublisherReferenceSchemaV1 } from '@daoyuan/workshop-governance/identity/domain';

/**
 * A reviewer has a waiting submission open while its page's heartbeats arrive. A reviewer whose last
 * heartbeat is older than this window no longer counts, so a closed page leaves within it.
 */
export const REVIEW_PRESENCE_WINDOW_SECONDS = 120;

/** How often an open submission page renews its reviewer's presence. */
export const REVIEW_PRESENCE_HEARTBEAT_SECONDS = 30;

/** The most reviewers a desk row or a submission page names. */
export const MAX_REVIEW_PRESENCE_REVIEWERS = 5;

/** The reviewers who have one submission open, most recently seen first. */
export const reviewPresenceReviewersSchemaV1 = z.array(workshopPublisherReferenceSchemaV1)
  .max(MAX_REVIEW_PRESENCE_REVIEWERS);

/** A reviewer on a desk row; the viewer's own presence reads as "You". */
export const reviewPresenceReviewerTransportSchemaV1 = workshopPublisherReferenceSchemaV1.extend({
  viewer: z.boolean(),
});

export type ReviewPresenceReviewerTransportV1 = z.infer<typeof reviewPresenceReviewerTransportSchemaV1>;
