'use client';

import {
  reviewQueueTransportResponseSchemaV1,
  reviewDiffDataTransportResponseSchemaV1,
  reviewSubmissionDetailTransportResponseSchemaV1,
  reviewSubmissionSectionTransportResponseSchemaV1,
  type ListReviewQueueQueryV1,
  type ReviewQueueTransportV1,
  type ReviewDiffDataTransportV1,
  type ReviewSubmissionDetailTransportV1,
  type ReviewSubmissionSectionQueryV1,
  type ReviewSubmissionSectionTransportV1,
} from '@/modules/review/domain';
import {
  requestWorkshopData,
} from '@/modules/client-data';
import {
  reviewPublicationViewSchema,
  type ReviewPublicationView,
} from '@/modules/review/ui';
import {
  workshopPublicationStatusResponseSchemaV1,
} from '@/modules/review/ui/publication-http';
import {
  reviewPublicationApiPath,
  reviewQueueApiPath,
  reviewSubmissionDiffApiPath,
  reviewSubmissionApiPath,
  reviewSubmissionSectionApiPath,
} from './routes';

export async function getReviewQueue(
  query: ListReviewQueueQueryV1,
): Promise<ReviewQueueTransportV1> {
  return (await requestWorkshopData(
    reviewQueueApiPath(query),
    reviewQueueTransportResponseSchemaV1,
  )).data;
}

export async function getReviewSubmission(
  submissionId: string,
): Promise<ReviewSubmissionDetailTransportV1> {
  return (await requestWorkshopData(
    reviewSubmissionApiPath(submissionId),
    reviewSubmissionDetailTransportResponseSchemaV1,
  )).data;
}

export async function getReviewSubmissionDiff(
  submissionId: string,
): Promise<ReviewDiffDataTransportV1> {
  return (await requestWorkshopData(
    reviewSubmissionDiffApiPath(submissionId),
    reviewDiffDataTransportResponseSchemaV1,
  )).data;
}

export async function getReviewSubmissionSection(
  submissionId: string,
  section: ReviewSubmissionSectionQueryV1,
): Promise<ReviewSubmissionSectionTransportV1> {
  return (await requestWorkshopData(
    reviewSubmissionSectionApiPath(submissionId, section),
    reviewSubmissionSectionTransportResponseSchemaV1,
  )).data;
}

export async function getReviewPublication(
  releasePublicationId: string,
): Promise<ReviewPublicationView> {
  const response = await requestWorkshopData(
    reviewPublicationApiPath(releasePublicationId),
    workshopPublicationStatusResponseSchemaV1,
  );
  return reviewPublicationViewSchema.parse(response.data);
}
