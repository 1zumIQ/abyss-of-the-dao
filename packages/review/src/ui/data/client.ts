'use client';
import {
  reviewQueueTransportResponseSchemaV1,
  reviewDiffDataTransportCodec,
  reviewSubmissionDetailTransportCodec,
  reviewSubmissionEntryRawTransportCodec,
  reviewSubmissionSectionTransportCodec,
  type ListReviewQueueQueryV1,
  type ReviewQueueTransportV1,
  type ReviewSubmissionDetailTransport,
  type ReviewSubmissionEntryRawTransport,
  type ReviewSubmissionSectionQueryV2,
  type ReviewSubmissionSectionTransport,
} from '@daoyuan/review/domain';
import type { ReviewDiffDataTransport } from '@daoyuan/domain/content-diff';
import {
  requestWorkshopData,
  WorkshopDataError,
} from '@daoyuan/workshop-client/data';
import {
  workshopPublicationStatusDataSchemaV1,
  workshopPublicationStatusResponseSchemaV1,
  workshopPublicationOperationsDataSchema,
  workshopPublicationOperationsResponseSchema,
  type WorkshopPublicationOperationsData,
  type WorkshopPublicationOperationsQuery,
  type WorkshopPublicationStatusDataV1,
} from '@daoyuan/publication/domain/browser-transport';
import {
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

export async function getReviewSubmission(
  submissionId: string,
  options: Readonly<{ includeInitialSections?: boolean }> = {},
): Promise<ReviewSubmissionDetailTransport> {
  const pathname = reviewSubmissionApiPath(submissionId);
  if (options.includeInitialSections) {
    try {
      return (await requestWorkshopData(
        `${pathname}?include=initial-sections`,
        reviewSubmissionDetailTransportCodec.decodedSchema,
      )).data;
    } catch (error) {
      // A cached page can reach an older deployment that rejects the additive
      // query. Its ordinary detail/section endpoints remain supported.
      if (!(error instanceof WorkshopDataError
        && error.status === 400 && error.code === 'INVALID_REQUEST')) throw error;
    }
  }
  return (await requestWorkshopData(
    pathname, reviewSubmissionDetailTransportCodec.decodedSchema,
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

export async function getReviewPublicationOperations(
  query: WorkshopPublicationOperationsQuery,
): Promise<WorkshopPublicationOperationsData> {
  const response = await requestWorkshopData(
    reviewPublicationOperationsApiPath(query),
    workshopPublicationOperationsResponseSchema,
  );
  return workshopPublicationOperationsDataSchema.parse(response.data);
}
