'use client';

import { useCallback, useState } from 'react';

import type { ReviewSubmissionSectionQueryV2 } from '@/modules/review/domain';
import { reviewSubmissionPagePath } from '@/modules/review/ui/routes';

export type ReviewSectionSelection = ReviewSubmissionSectionQueryV2 | null;

function selectionPath(
  submissionId: string,
  query: ReviewSectionSelection,
): string {
  return reviewSubmissionPagePath(submissionId, query);
}

/**
 * 区段选择的客户端所有者。初始值来自服务端解析的 searchParams(深链入口,
 * 非法参数已在服务端 notFound);之后由 ReviewSectionLink 拦截点击驱动,
 * SWR 按选择拉取区段——不再触发 RSC 导航。地址栏用 replaceState 同步
 * (沿用 EntryWorkspace 的既有模式:保留 history.state、不堆历史栈),
 * 与当前值等值的选择完全 no-op(只读页面不重复请求)。server prop 变化
 * (真实导航:定位锚点、前进/后退)时按值重同步。
 */
export function useReviewSectionSelection(
  submissionId: string,
  initialQuery: ReviewSectionSelection,
): readonly [
  ReviewSectionSelection,
  (query: ReviewSectionSelection) => void,
] {
  const syncKey = selectionPath(submissionId, initialQuery);
  const [selection, setSelection] = useState<ReviewSectionSelection>(initialQuery);
  const [syncedKey, setSyncedKey] = useState(syncKey);
  if (syncKey !== syncedKey) {
    setSyncedKey(syncKey);
    setSelection(initialQuery);
  }

  const selectSection = useCallback((query: ReviewSectionSelection) => {
    const path = selectionPath(submissionId, query);
    if (path === selectionPath(submissionId, selection)) return;
    setSelection(query);
    window.history.replaceState(window.history.state, '', path);
  }, [selection, submissionId]);

  return [selection, selectSection] as const;
}
