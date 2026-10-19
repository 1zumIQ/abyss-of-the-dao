'use client';
import { useState } from 'react';
import useSWRImmutable from 'swr/immutable';

import type { WorkshopDataError } from '@/modules/client-data';
import { workshopDataKeys } from '@/modules/client-data';
import type {
  ReviewSubmissionSectionQueryV2,
  ReviewSubmissionSectionTransportV2,
} from '@/modules/review/domain';

import { getReviewSubmissionSection } from './client';

/** List sections each maintain an independent pagination stack. */
export type ReviewListSectionKind =
  | 'entries'
  | 'assets'
  | 'styles'
  | 'opening-presets'
  | 'validation';

export type ReviewListSectionPage<K extends ReviewListSectionKind> = Extract<
  ReviewSubmissionSectionTransportV2,
  { kind: K }
>;

/** On-demand section reads use review cursor-stack semantics. SWRImmutable caches offsets for deep-link and history reuse. Pagination replaces the page rather than appending. */
export function useReviewSectionPage<K extends ReviewListSectionKind>(
  submissionId: string,
  kind: K,
  enabled = true,
) {
  const [offsets, setOffsets] = useState<number[]>([0]);
  const offset = offsets.at(-1) ?? 0;
  const query = { kind, offset } as ReviewSubmissionSectionQueryV2;
  const state = useSWRImmutable<
    ReviewListSectionPage<K>,
    WorkshopDataError
  >(
    enabled
      ? workshopDataKeys.reviewSubmissionSection(submissionId, query)
      : null,
    () => getReviewSubmissionSection(submissionId, query) as Promise<
      ReviewListSectionPage<K>
    >,
  );

  const page = state.data ?? null;
  const nextOffset = page?.nextOffset ?? null;
  return {
    page,
    /** Current page offset. The list contract returns only total and nextOffset; the client owns the starting offset. */
    offset,
    error: state.error,
    isLoading: state.isLoading,
    canPrevious: offsets.length > 1,
    canNext: nextOffset !== null,
    onPrevious() {
      setOffsets((current) => current.slice(0, -1));
    },
    onNext() {
      if (nextOffset !== null) {
        setOffsets((current) => [...current, nextOffset]);
      }
    },
    reload() {
      void state.mutate();
    },
  };
}
