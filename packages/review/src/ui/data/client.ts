'use client';
import {
  reviewDecisionsResponseSchemaV1,
  reviewPublicationTasksResponseSchemaV1,
  reviewQueueTransportResponseSchemaV1,
  reviewDiffChangeTransportCodec,
  reviewDiffDataTransportCodec,
  reviewSubmissionDetailTransportCodec,
  reviewSubmissionEntryRawTransportCodec,
  reviewSubmissionSectionTransportCodec,
  type ListReviewDecisionsQueryV1,
  type ListReviewQueueQueryV1,
  type ReviewDecisionsTransportV1,
  type ReviewDiffChangeQueryV1,
  type ReviewDiffChangeTransport,
  type ReviewPublicationTasksV1,
  type ReviewQueueTransportV1,
  type ReviewSubmissionDetailTransport,
  type ReviewSubmissionEntryRawTransport,
  type ReviewSubmissionSectionQueryV2,
  type ReviewSubmissionDiffTransport,
  type ReviewSubmissionSectionTransport,
} from '@daoyuan/review/domain';
import {
  requestWorkshopData,
} from '@daoyuan/workshop-client/data';
import {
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
  reviewSubmissionDiffChangeApiPath,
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
      { subsystem: 'review', operation: 'list_queue' },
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
      { subsystem: 'review', operation: 'list_decisions' },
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
      path, reviewSubmissionDetailTransportCodec.decodedSchema, { subsystem: 'review', operation: 'get_submission' },
    ))).data;
  }));
}

export function getReviewSubmissionDiff(
  submissionId: string,
): Promise<ReviewSubmissionDiffTransport> {
  return runPromise(Effect.gen(function* () {
    return (yield* awaitPort(requestWorkshopData(
      reviewSubmissionDiffApiPath(submissionId),
      reviewDiffDataTransportCodec.decodedSchema,
      { subsystem: 'review', operation: 'get_submission_diff' },
    ))).data;
  }));
}

/** One change of the diff with all its values. */
export function getReviewDiffChange(
  submissionId: string,
  query: ReviewDiffChangeQueryV1,
): Promise<ReviewDiffChangeTransport> {
  return runPromise(Effect.gen(function* () {
    return (yield* awaitPort(requestWorkshopData(
      reviewSubmissionDiffChangeApiPath(submissionId, query),
      reviewDiffChangeTransportCodec.decodedSchema,
      { subsystem: 'review', operation: 'get_submission_diff_change' },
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
      { subsystem: 'review', operation: 'get_submission_section' },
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
      { subsystem: 'review', operation: 'get_submission_entry' },
    ))).data;
  }));
}

export function getReviewPublication(
  releasePublicationId: string,
): Promise<WorkshopPublicationStatusDataV1> {
  return runPromise(Effect.gen(function* () {
    return (yield* awaitPort(requestWorkshopData(
      reviewPublicationApiPath(releasePublicationId),
      workshopPublicationStatusResponseSchemaV1,
      { subsystem: 'publication', operation: 'get_publication_status' },
    ))).data;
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
      { subsystem: 'publication', operation: 'list_publication_operations' },
    ))).data;
  }));
}
