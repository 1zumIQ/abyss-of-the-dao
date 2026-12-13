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
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

export function getReviewQueue(
  query: ListReviewQueueQueryV1,
): Promise<ReviewQueueTransportV1> {
  return runPromise(Effect.gen(function* () {
    return (yield* awaitPort(requestWorkshopData(
      reviewQueueApiPath(query),
      reviewQueueTransportResponseSchemaV1,
    ))).data;
  }));
}

/** The desk's recent decisions, newest first. */
export function getReviewDecisions(
  query: ListReviewDecisionsQueryV1,
): Promise<ReviewDecisionsTransportV1> {
  return runPromise(Effect.gen(function* () {
    return (yield* awaitPort(requestWorkshopData(
      reviewDecisionsApiPath(query),
      reviewDecisionsResponseSchemaV1,
    ))).data;
  }));
}

export function getReviewSubmission(
  submissionId: string,
  options: Readonly<{ includeInitialSections?: boolean }> = {},
): Promise<ReviewSubmissionDetailTransport> {
  return runPromise(Effect.gen(function* () {
    const pathname = reviewSubmissionApiPath(submissionId);
    const path = options.includeInitialSections
      ? `${pathname}?include=initial-sections`
      : pathname;
    return (yield* awaitPort(requestWorkshopData(
      path, reviewSubmissionDetailTransportCodec.decodedSchema,
    ))).data;
  }));
}

export function getReviewSubmissionDiff(
  submissionId: string,
): Promise<ReviewDiffDataTransport> {
  return runPromise(Effect.gen(function* () {
    return (yield* awaitPort(requestWorkshopData(
      reviewSubmissionDiffApiPath(submissionId),
      reviewDiffDataTransportCodec.decodedSchema,
    ))).data;
  }));
}

export function getReviewSubmissionSection(
  submissionId: string,
  section: ReviewSubmissionSectionQueryV2,
): Promise<ReviewSubmissionSectionTransport> {
  return runPromise(Effect.gen(function* () {
    return (yield* awaitPort(requestWorkshopData(
      reviewSubmissionSectionApiPath(submissionId, section),
      reviewSubmissionSectionTransportCodec.decodedSchema,
    ))).data;
  }));
}

export function getReviewSubmissionEntry(
  submissionId: string,
  entryId: string,
): Promise<ReviewSubmissionEntryRawTransport> {
  return runPromise(Effect.gen(function* () {
    return (yield* awaitPort(requestWorkshopData(
      reviewSubmissionEntryApiPath(submissionId, entryId),
      reviewSubmissionEntryRawTransportCodec.decodedSchema,
    ))).data;
  }));
}

export function getReviewPublication(
  releasePublicationId: string,
): Promise<WorkshopPublicationStatusDataV1> {
  return runPromise(Effect.gen(function* () {
    const response = yield* awaitPort(requestWorkshopData(
      reviewPublicationApiPath(releasePublicationId),
      workshopPublicationStatusResponseSchemaV1,
    ));
    return workshopPublicationStatusDataSchemaV1.parse(response.data);
  }));
}

/** The desk's publication tasks, each with the approval that started it. */
export function getReviewPublicationOperations(
  query: WorkshopPublicationOperationsQuery,
): Promise<ReviewPublicationTasksV1> {
  return runPromise(Effect.gen(function* () {
    return (yield* awaitPort(requestWorkshopData(
      reviewPublicationOperationsApiPath(query),
      reviewPublicationTasksResponseSchemaV1,
    ))).data;
  }));
}
