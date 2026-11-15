import 'server-only';

import { readReviewPublicationApprovals } from '@daoyuan/review/server/drizzle-read-persistence';
import { createWorkshopPublicationReviewReads } from '@daoyuan/review/server/publication-read-operations';
import { withWorkshopDb } from '@/platform/database';
import {
  listPublicationOperations,
  readPublicationStatus,
} from '@/platform/publication/administration-runtime';

const reads = createWorkshopPublicationReviewReads({
  readPublicationStatus,
  listPublicationOperations,
  readPublicationApprovals: (releasePublicationIds) => withWorkshopDb((database) => (
    database.transaction((transaction) => (
      readReviewPublicationApprovals(transaction, releasePublicationIds)
    ))
  )),
});

export const readWorkshopPublicationStatus = reads.readWorkshopPublicationStatus;
export const listWorkshopPublicationOperations = reads.listWorkshopPublicationOperations;
