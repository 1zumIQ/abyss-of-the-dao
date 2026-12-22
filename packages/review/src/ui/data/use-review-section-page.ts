'use client';
import useSWRImmutable from 'swr/immutable';

import type { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { useHistoryEntryState } from '@daoyuan/workshop-client/shell/use-history-entry-state';
import type {
  ReviewSubmissionSectionQueryV2,
  ReviewSubmissionSectionTransport,
} from '@daoyuan/review/domain';

import { getReviewSubmissionSection } from './client';
import { reviewDataKeys } from './keys';

/** List sections each maintain an independent pagination stack. */
export type ReviewListSectionKind =
  | 'entries'
  | 'assets'
  | 'styles'
  | 'opening-presets'
  | 'validation'
  | 'feedback';

export type ReviewListSectionPage<K extends ReviewListSectionKind> = Extract<
  ReviewSubmissionSectionTransport,
  { kind: K }
>;

function decodeOffsets(value: unknown): number[] | null {
  return Array.isArray(value) && value.length > 0
    && value.every((offset) => Number.isSafeInteger(offset) && offset >= 0)
    ? value as number[]
    : null;
}

/** On-demand section reads use review cursor-stack semantics. SWRImmutable caches offsets for deep-link and history reuse. Pagination replaces the page rather than appending. The offset stack is recorded on the history entry, so returning to the submission resumes each section's page. */
export function useReviewSectionPage<K extends ReviewListSectionKind>(
  submissionId: string,
  kind: K,
  { enabled = true, initialOffset = 0 }: Readonly<{
    enabled?: boolean;
    /** The page a deep link names; the first page stays reachable before it. */
    initialOffset?: number;
  }> = {},
) {
  const [offsets, setOffsets] = useHistoryEntryState<number[]>(
    `review-section:${submissionId}:${kind}`,
    initialOffset === 0 ? [0] : [0, initialOffset],
    decodeOffsets,
  );
  const offset = offsets.at(-1) ?? 0;
  const query = { kind, offset } as ReviewSubmissionSectionQueryV2;
  const state = useSWRImmutable<
    ReviewListSectionPage<K>,
    WorkshopDataError
  >(
    enabled
      ? reviewDataKeys.submissionSection(submissionId, query)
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
      if (offsets.length > 1) setOffsets(offsets.slice(0, -1));
    },
    onNext() {
      if (nextOffset !== null) setOffsets([...offsets, nextOffset]);
    },
    reload() {
      void state.mutate();
    },
  };
}
