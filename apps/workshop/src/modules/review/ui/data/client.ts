'use client';

import {
  reviewQueueTransportResponseSchemaV1,
  reviewDiffDataTransportResponseSchemaV1,
  reviewSubmissionDetailTransportResponseSchemaV1,
  reviewSubmissionEntryRawTransportResponseSchemaV1,
  reviewSubmissionSectionTransportResponseSchemaV1,
  type ListReviewQueueQueryV1,
  type ReviewQueueTransportV1,
  type ReviewDiffDataTransportV1,
  type ReviewSubmissionDetailTransportV1,
  type ReviewSubmissionEntryRawTransportV1,
  type ReviewSubmissionSectionQueryV1,
  type ReviewSubmissionSectionTransportV1,
} from '@/modules/review/domain';
import {
  requestWorkshopData,
} from '@/modules/client-data';
import {
  workshopPublicationStatusDataSchemaV1,
  workshopPublicationStatusResponseSchemaV1,
  workshopPublicationOperationsDataSchema,
  workshopPublicationOperationsResponseSchema,
  type WorkshopPublicationOperationsData,
  type WorkshopPublicationOperationsQuery,
  type WorkshopPublicationStatusDataV1,
} from '@/modules/publication/domain/browser-transport';
import {
  reviewPublicationApiPath,
  reviewPublicationOperationsApiPath,
  reviewQueueApiPath,
  reviewSubmissionDiffApiPath,
  reviewSubmissionApiPath,
  reviewSubmissionEntryApiPath,
  reviewSubmissionSectionApiPath,
} from '@/modules/review/ui/routes';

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

export async function getReviewSubmissionEntry(
  submissionId: string,
  entryId: string,
): Promise<ReviewSubmissionEntryRawTransportV1> {
  return (await requestWorkshopData(
    reviewSubmissionEntryApiPath(submissionId, entryId),
    reviewSubmissionEntryRawTransportResponseSchemaV1,
  )).data;
}

export async function getReviewPublication(
  releasePublicationId: string,
): Promise<WorkshopPublicationStatusDataV1> {
  const response = await requestWorkshopData(
    reviewPublicationApiPath(releasePublicationId),
    workshopPublicationStatusResponseSchemaV1,
  );
  return workshopPublicationStatusDataSchemaV1.parse(response.data);
}

export async function getReviewPublicationOperations(
  query: WorkshopPublicationOperationsQuery,
): Promise<WorkshopPublicationOperationsData> {
  const response = await requestWorkshopData(
    reviewPublicationOperationsApiPath(query),
    workshopPublicationOperationsResponseSchema,
  );
  return workshopPublicationOperationsDataSchema.parse(response.data);
}
