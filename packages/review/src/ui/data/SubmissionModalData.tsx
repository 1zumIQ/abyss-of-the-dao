'use client';
import dynamic from 'next/dynamic';
import { useMemo } from 'react';

import type {
  ReviewSubmissionSectionQueryV2,
} from '@daoyuan/review/domain';

import {
  useReviewSubmissionEntry,
  useReviewSubmissionSection,
} from './hooks';

// The modal brings every entry kind's renderer and the media stack; a reader may never open one.
const ReviewSubmissionModal = dynamic(() => (
  import('@daoyuan/review/ui/client/ReviewSubmissionModal').then((module) => module.ReviewSubmissionModal)
));

export type SubmissionModalTarget =
  | Readonly<{ kind: 'entry'; entryId: string }>
  | Readonly<{ kind: 'opening-preset'; entryId: string }>
  | Readonly<{ kind: 'style'; path: string }>;

export function isModalTarget(
  query: ReviewSubmissionSectionQueryV2 | null,
): query is SubmissionModalTarget {
  return query !== null
    && (query.kind === 'entry'
      || query.kind === 'opening-preset'
      || query.kind === 'style');
}

/** Modal data ownership lazily loads and caches entry source, preset details, and style source by target. Image dimensions reuse the asset SWR cache. The modal only renders. */
export function SubmissionModalData({
  hasAssets,
  onClose,
  submissionId,
  target,
  title,
}: Readonly<{
  /** Whether the submission has assets whose dimensions the entry source can use. */
  hasAssets: boolean;
  onClose(): void;
  submissionId: string;
  target: SubmissionModalTarget | null;
  title: string;
}>) {
  const entryState = useReviewSubmissionEntry(
    submissionId,
    target?.kind === 'entry' ? target.entryId : null,
  );
  const presetState = useReviewSubmissionSection(
    submissionId,
    target?.kind === 'opening-preset'
      ? { kind: 'opening-preset', entryId: target.entryId }
      : null,
  );
  const styleState = useReviewSubmissionSection(
    submissionId,
    target?.kind === 'style' ? { kind: 'style', path: target.path } : null,
  );
  const assetsState = useReviewSubmissionSection(
    submissionId,
    hasAssets && target?.kind === 'entry' ? { kind: 'assets', offset: 0 } : null,
  );

  const assetPreviewById = useMemo(() => {
    const items = assetsState.data?.kind === 'assets' ? assetsState.data.items : [];
    return new Map(items.map(({ asset, assetId }) => [
      assetId,
      { height: asset.preview.height, width: asset.preview.width },
    ]));
  }, [assetsState.data]);

  if (!isModalTarget(target)) return null;

  const detail = (() => {
    if (target.kind === 'entry') {
      const raw = entryState.data;
      return raw
        ? {
          kind: 'entry' as const,
          entryId: target.entryId,
          raw,
        }
        : null;
    }
    if (target.kind === 'opening-preset') {
      const section = presetState.data;
      return section && section.kind === 'opening-preset'
        ? {
          kind: 'opening-preset' as const,
          entryId: target.entryId,
          preset: section.preset,
        }
        : null;
    }
    const section = styleState.data;
    return section && section.kind === 'style'
      ? { kind: 'style' as const, section }
      : null;
  })();

  const failed = detail === null
    && (entryState.error !== undefined
      || presetState.error !== undefined
      || styleState.error !== undefined);
  const retry = () => {
    if (target.kind === 'entry') void entryState.mutate();
    if (target.kind === 'opening-preset') void presetState.mutate();
    if (target.kind === 'style') void styleState.mutate();
  };

  return (
    <ReviewSubmissionModal
      assetPreviewById={assetPreviewById}
      detail={detail}
      failed={failed}
      onClose={onClose}
      onRetry={retry}
      submissionId={submissionId}
      title={title}
    />
  );
}
