'use client';
import * as Effect from 'effect/Effect';
import { useMemo, useState } from 'react';

import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { useTranslations } from '@daoyuan/i18n/react';
import { importClientModule } from '@daoyuan/monitoring/client-module';
import type {
  ReviewSubmissionSectionQueryV2,
} from '@daoyuan/review/domain';
import { useToast } from '@daoyuan/ui/toast';
import type { ReviewSubmissionModalProps } from '@daoyuan/review/ui/client/ReviewSubmissionModal';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

import {
  useReviewSubmissionEntry,
  useReviewSubmissionSection,
} from './hooks';
import { messages } from './messages';

/**
 * The modal brings every entry kind's renderer and the media stack; a reader may never open one.
 * It loads outside React.lazy, which would hold back the page's updates until the code arrives and,
 * when it does not, replace the page and the decision typed on it with the route's error screen.
 */
const submissionModalModule = importClientModule(
  'review_submission_modal',
  () => import('@daoyuan/review/ui/client/ReviewSubmissionModal'),
);

type ReviewSubmissionModal = Effect.Success<typeof submissionModalModule>['ReviewSubmissionModal'];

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
  work,
}: Readonly<{
  /** Whether the submission has assets whose dimensions the entry source can use. */
  hasAssets: boolean;
  onClose(): void;
  submissionId: string;
  target: SubmissionModalTarget | null;
  title: string;
  work: ReviewSubmissionModalProps['work'];
}>) {
  const translateCopy = useTranslations(messages);
  const { showToast } = useToast();
  const [Modal, setModal] = useState<ReviewSubmissionModal | null>(null);
  useScopedEffect(() => (target === null || Modal !== null ? undefined : submissionModalModule.pipe(
    Effect.map((module) => { setModal(() => module.ReviewSubmissionModal); }),
    Effect.catch((error) => Effect.sync(() => {
      reportWorkshopClientFailure(error, { subsystem: 'review', operation: 'load_submission_modal', retryable: true });
      showToast({ message: translateCopy('reviewsubmissionmodaldata.detailsCouldNotOpen'), tone: 'error' });
      // Ending the selection lets the next click ask for the modal again.
      onClose();
    })),
  )), [target, Modal, onClose, showToast, translateCopy]);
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

  if (!isModalTarget(target) || Modal === null) return null;

  const detail = (() => {
    if (target.kind === 'entry') {
      const raw = entryState.data;
      return raw
        ? { kind: 'entry' as const, raw }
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
    <Modal
      assetPreviewById={assetPreviewById}
      detail={detail}
      failed={failed}
      onClose={onClose}
      onRetry={retry}
      submissionId={submissionId}
      title={title}
      work={work}
    />
  );
}
