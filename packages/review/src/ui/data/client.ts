'use client';
import {
  reviewDecisionsResponseSchemaV1,
  reviewPublicationTasksResponseSchemaV1,
  reviewQueueTransportResponseSchemaV1,
  reviewDiffDataTransportCodec,
  reviewSubmissionDetailTransportCodec,
  reviewSubmissionEntryRawTransportCodec,
  reviewSubmissionSectionTransportCodec,
  type ListReviewDecisionsQueryV1,
  type ListReviewQueueQueryV1,
  type ReviewDecisionsTransportV1,
  type ReviewPublicationTasksV1,
  type ReviewQueueTransportV1,
  type ReviewSubmissionDetailTransport,
  type ReviewSubmissionEntryRawTransport,
  type ReviewSubmissionSectionQueryV2,
  type ReviewSubmissionSectionTransport,
} from '@daoyuan/review/domain';
import type { ReviewDiffDataTransport } from '@daoyuan/domain/content-diff';
import {
  requestWorkshopData,
} from '@daoyuan/workshop-client/data';
import {
  workshopPublicationStatusDataSchemaV1,
  workshopPublicationStatusResponseSchemaV1,
  type WorkshopPublicationOperationsQuery,
  type WorkshopPublicationStatusDataV1,
} from '@daoyuan/publication/domain/browser-transport';
import {
  reviewDecisionsApiPath,
  reviewPublicationApiPath,
  reviewPublicationOperationsApiPath,
  reviewQueueApiPath,
  reviewSubmissionDiffApiPath,
  reviewSubmissionApiPath,
  reviewSubmissionEntryApiPath,
  reviewSubmissionSectionApiPath,
} from '@daoyuan/review/ui/routes';

export async function getReviewQueue(
  query: ListReviewQueueQueryV1,
): Promise<ReviewQueueTransportV1> {
  return (await requestWorkshopData(
    reviewQueueApiPath(query),
    reviewQueueTransportResponseSchemaV1,
  )).data;
}

/** The desk's recent decisions, newest first. */
export async function getReviewDecisions(
  query: ListReviewDecisionsQueryV1,
): Promise<ReviewDecisionsTransportV1> {
  return (await requestWorkshopData(
    reviewDecisionsApiPath(query),
    reviewDecisionsResponseSchemaV1,
  )).data;
}

export async function getReviewSubmission(
  submissionId: string,
  options: Readonly<{ includeInitialSections?: boolean }> = {},
): Promise<ReviewSubmissionDetailTransport> {
  const pathname = reviewSubmissionApiPath(submissionId);
  const path = options.includeInitialSections
    ? `${pathname}?include=initial-sections`
    : pathname;
  return (await requestWorkshopData(
    path, reviewSubmissionDetailTransportCodec.decodedSchema,
  )).data;
}

export async function getReviewSubmissionDiff(
  submissionId: string,
): Promise<ReviewDiffDataTransport> {
  return (await requestWorkshopData(
    reviewSubmissionDiffApiPath(submissionId),
    reviewDiffDataTransportCodec.decodedSchema,
  )).data;
}

export async function getReviewSubmissionSection(
  submissionId: string,
  section: ReviewSubmissionSectionQueryV2,
): Promise<ReviewSubmissionSectionTransport> {
  return (await requestWorkshopData(
    reviewSubmissionSectionApiPath(submissionId, section),
    reviewSubmissionSectionTransportCodec.decodedSchema,
  )).data;
}

export async function getReviewSubmissionEntry(
  submissionId: string,
  entryId: string,
): Promise<ReviewSubmissionEntryRawTransport> {
  return (await requestWorkshopData(
    reviewSubmissionEntryApiPath(submissionId, entryId),
    reviewSubmissionEntryRawTransportCodec.decodedSchema,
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

/** The desk's publication tasks, each with the approval that started it. */
export async function getReviewPublicationOperations(
  query: WorkshopPublicationOperationsQuery,
): Promise<ReviewPublicationTasksV1> {
  return (await requestWorkshopData(
    reviewPublicationOperationsApiPath(query),
    reviewPublicationTasksResponseSchemaV1,
  )).data;
}
