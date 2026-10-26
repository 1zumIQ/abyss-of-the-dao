import 'server-only';

import { createWorkshopPublicationReviewReads } from '@daoyuan/review/server/publication-read-operations';
import {
  listPublicationOperations,
  readPublicationStatus,
} from '@/platform/publication/administration-runtime';

const reads = createWorkshopPublicationReviewReads({
  readPublicationStatus,
  listPublicationOperations,
});

export const readWorkshopPublicationStatus = reads.readWorkshopPublicationStatus;
export const listWorkshopPublicationOperations = reads.listWorkshopPublicationOperations;
