'use client';
import { useRef } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import useSWRImmutable from 'swr/immutable';

import {
  workshopDataKeys,
  WorkshopDataError,
} from '@/modules/client-data';
import {
  type ListReviewQueueQueryV1,
  type ReviewSubmissionSectionQueryV2,
  reviewSubmissionSectionQuerySchemaV2,
} from '@/modules/review/domain';
import type {
  WorkshopPublicationOperationsQuery,
} from '@/modules/publication/domain/browser-transport';

import {
  getReviewPublication,
  getReviewPublicationOperations,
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

export function reviewPublicationOperationsRefreshInterval(
  operations: Readonly<{ items: readonly Readonly<{ status: string }>[] }> | undefined,
): number {
  return operations?.items.some(
    (operation) => operation.status === 'pending' || operation.status === 'running',
  ) ? 5_000 : 0;
}

/** Shared list hook retains previous-page data when its key changes, keeping list and pagination mounted. */
const listOptions = Object.freeze({
  keepPreviousData: true,
  refreshInterval: reviewPublicationOperationsRefreshInterval,
});

export function useReviewPublicationOperations(
  query: WorkshopPublicationOperationsQuery,
) {
  return useSWR<
    Awaited<ReturnType<typeof getReviewPublicationOperations>>,
    WorkshopDataError
  >(
    workshopDataKeys.reviewPublicationOperations(query),
    () => getReviewPublicationOperations(query),
    listOptions,
  );
}

export function useReviewQueue(query: ListReviewQueueQueryV1) {
  return useSWR<
    Awaited<ReturnType<typeof getReviewQueue>>,
    WorkshopDataError
  >(
    workshopDataKeys.reviewQueue(query),
    () => getReviewQueue(query),
    { keepPreviousData: true },
  );
}

export function useReviewSubmission(submissionId: string) {
  const { mutate } = useSWRConfig();
  const bootstrapped = useRef<Readonly<{
    submissionId: string; mutate: typeof mutate;
  }> | null>(null);
  return useSWR<
    Awaited<ReturnType<typeof getReviewSubmission>>,
    WorkshopDataError
  >(
    workshopDataKeys.reviewSubmission(submissionId),
    async () => {
      const includeInitialSections = bootstrapped.current?.submissionId !== submissionId
        || bootstrapped.current.mutate !== mutate;
      const detail = await getReviewSubmission(submissionId, { includeInitialSections });
      // Seed the existing actor-scoped immutable section keys before exposing
      // detail: mounted sections then reuse those pages without another GET.
      for (const section of detail.initialSections ?? []) {
        const query = reviewSubmissionSectionQuerySchemaV2.parse(
          section.kind === 'readme' ? { kind: section.kind } : { kind: section.kind, offset: 0 },
        );
        await mutate(workshopDataKeys.reviewSubmissionSection(submissionId, query), section, false);
      }
      bootstrapped.current = { submissionId, mutate };
      // The sections live in their existing cache entries. Metadata refreshes
      // must not retain or request the bundled previews again.
      const metadata = { ...detail };
      delete metadata.initialSections;
      return metadata;
    },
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
  section: ReviewSubmissionSectionQueryV2 | null,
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

export function useReviewSubmissionEntry(
  submissionId: string,
  entryId: string | null,
) {
  return useSWR<
    Awaited<ReturnType<typeof getReviewSubmissionEntry>>,
    WorkshopDataError
  >(
    entryId === null
      ? null
      : workshopDataKeys.reviewSubmissionEntry(submissionId, entryId),
    () => getReviewSubmissionEntry(submissionId, entryId!),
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
