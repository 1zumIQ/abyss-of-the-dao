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

/** 列表型分区;各自维护独立的分页栈,逐页浏览。 */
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

/**
 * 分区按需读取的所有者:沿用审核发布操作的游标栈模式,当前偏移命中
 * SWRImmutable 缓存(深链回退、前进后退不重复请求),翻页只替换不追加。
 */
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
    /** 当前页偏移;列表页契约只回传 total/nextOffset,起始位置由这里给出。 */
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
