'use client';
import { useRef } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import useSWRImmutable from 'swr/immutable';

import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import {
  type ListReviewDecisionsQueryV1,
  type ListReviewQueueQueryV1,
  type ReviewSubmissionSectionQueryV2,
  reviewSubmissionSectionQuerySchemaV2,
} from '@daoyuan/review/domain';
import type {
  WorkshopPublicationOperationsQuery,
} from '@daoyuan/publication/domain/browser-transport';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  getReviewDecisions,
  getReviewPublication,
  getReviewPublicationOperations,
  getReviewQueue,
  getReviewSubmission,
  getReviewSubmissionDiff,
  getReviewSubmissionEntry,
  getReviewSubmissionSection,
} from './client';
import { reviewDataKeys } from './keys';

export function reviewPublicationRefreshInterval(
  status: 'pending' | 'running' | 'failed' | 'succeeded' | undefined,
): number {
  return status === 'pending' || status === 'running' ? 5_000 : 0;
}

/** Publication tasks refresh every five seconds while one of them is waiting or publishing. */
export function reviewPublicationOperationsRefreshInterval(
  tasks: Readonly<{
    items: readonly Readonly<{ operation: Readonly<{ status: string }> }>[];
  }> | undefined,
): number {
  return tasks?.items.some(
    ({ operation }) => operation.status === 'pending' || operation.status === 'running',
  ) ? 5_000 : 0;
}

/** Shared list hook retains previous-page data when its key changes, keeping list and pagination mounted. */
const listOptions = Object.freeze({
  keepPreviousData: true,
  refreshInterval: reviewPublicationOperationsRefreshInterval,
});

/** `enabled: false` makes no request, so a reader the desk refused isn't asked for a second refusal. */
export function useReviewPublicationOperations(
  query: WorkshopPublicationOperationsQuery,
  { enabled = true }: Readonly<{ enabled?: boolean }> = {},
) {
  return useSWR<
    Awaited<ReturnType<typeof getReviewPublicationOperations>>,
    WorkshopDataError
  >(
    enabled ? reviewDataKeys.publicationOperations(query) : null,
    () => getReviewPublicationOperations(query),
    listOptions,
  );
}

export function useReviewQueue(query: ListReviewQueueQueryV1) {
  return useSWR<
    Awaited<ReturnType<typeof getReviewQueue>>,
    WorkshopDataError
  >(
    reviewDataKeys.queue(query),
    () => getReviewQueue(query),
    { keepPreviousData: true },
  );
}

export function useReviewDecisions(query: ListReviewDecisionsQueryV1) {
  return useSWR<
    Awaited<ReturnType<typeof getReviewDecisions>>,
    WorkshopDataError
  >(
    reviewDataKeys.decisions(query),
    () => getReviewDecisions(query),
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
    reviewDataKeys.submission(submissionId),
    () => runPromise(Effect.gen(function* () {
      const includeInitialSections = bootstrapped.current?.submissionId !== submissionId
        || bootstrapped.current.mutate !== mutate;
      const detail = yield* awaitPort(getReviewSubmission(submissionId, { includeInitialSections }));
      // Seed the existing actor-scoped immutable section keys before exposing
      // detail: mounted sections then reuse those pages without another GET.
      for (const section of detail.initialSections ?? []) {
        const query = reviewSubmissionSectionQuerySchemaV2.parse(
          section.kind === 'readme' ? { kind: section.kind } : { kind: section.kind, offset: 0 },
        );
        yield* awaitPort(mutate(reviewDataKeys.submissionSection(submissionId, query), section, false));
      }
      bootstrapped.current = { submissionId, mutate };
      // The sections live in their existing cache entries. Metadata refreshes
      // must not retain or request the bundled previews again.
      const metadata = { ...detail };
      delete metadata.initialSections;
      return metadata;
    })),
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
    enabled ? reviewDataKeys.submissionDiff(submissionId) : null,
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
      : reviewDataKeys.submissionSection(submissionId, section),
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
      : reviewDataKeys.submissionEntry(submissionId, entryId),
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
      : reviewDataKeys.publication(releasePublicationId),
    () => getReviewPublication(releasePublicationId!),
    {
      refreshInterval: (publication) => (
        reviewPublicationRefreshInterval(publication?.status)
      ),
    },
  );
}
