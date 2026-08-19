'use client';

import useSWR from 'swr';
import useSWRImmutable from 'swr/immutable';

import {
  workshopDataKeys,
  WorkshopDataError,
} from '@/modules/client-data';
import {
  type ListReviewQueueQueryV1,
  type ReviewSubmissionSectionQueryV1,
} from '@/modules/review/domain';

import {
  getReviewPublication,
  getReviewQueue,
  getReviewSubmission,
  getReviewSubmissionDiff,
  getReviewSubmissionEntry,
  getReviewSubmissionSection,
} from './client';

export function reviewPublicationRefreshInterval(
  status: 'pending' | 'running' | 'failed' | 'succeeded' | undefined,
): number {
  return status === 'pending' || status === 'running' ? 5_000 : 0;
}

export function useReviewQueue(query: ListReviewQueueQueryV1) {
  return useSWR<
    Awaited<ReturnType<typeof getReviewQueue>>,
    WorkshopDataError
  >(
    workshopDataKeys.reviewQueue(query),
    () => getReviewQueue(query),
  );
}

export function useReviewSubmission(submissionId: string) {
  return useSWR<
    Awaited<ReturnType<typeof getReviewSubmission>>,
    WorkshopDataError
  >(
    workshopDataKeys.reviewSubmission(submissionId),
    () => getReviewSubmission(submissionId),
  );
}

export function useReviewSubmissionDiff(
  submissionId: string,
  enabled: boolean,
) {
  return useSWR<
    Awaited<ReturnType<typeof getReviewSubmissionDiff>>,
    WorkshopDataError
  >(
    enabled ? workshopDataKeys.reviewSubmissionDiff(submissionId) : null,
    () => getReviewSubmissionDiff(submissionId),
  );
}

export function useReviewSubmissionSection(
  submissionId: string,
  section: ReviewSubmissionSectionQueryV1 | null,
) {
  return useSWRImmutable<
    Awaited<ReturnType<typeof getReviewSubmissionSection>>,
    WorkshopDataError
  >(
    section === null
      ? null
      : workshopDataKeys.reviewSubmissionSection(submissionId, section),
    () => getReviewSubmissionSection(submissionId, section!),
  );
}

export function useReviewSubmissionEntry(submissionId: string, entryId: string) {
  return useSWR<
    Awaited<ReturnType<typeof getReviewSubmissionEntry>>,
    WorkshopDataError
  >(
    workshopDataKeys.reviewSubmissionEntry(submissionId, entryId),
    () => getReviewSubmissionEntry(submissionId, entryId),
  );
}

export function useReviewPublication(
  releasePublicationId: string | null,
) {
  return useSWR<
    Awaited<ReturnType<typeof getReviewPublication>>,
    WorkshopDataError
  >(
    releasePublicationId === null
      ? null
      : workshopDataKeys.reviewPublication(releasePublicationId),
    () => getReviewPublication(releasePublicationId!),
    {
      refreshInterval: (publication) => (
        reviewPublicationRefreshInterval(publication?.status)
      ),
    },
  );
}
