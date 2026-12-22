'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { ModalEntryLayout } from '@daoyuan/modal/entry';

import { EntryModalSummaryHead } from '@daoyuan/release-presentation/ui/EntryModalSummaryHead';
import { openingModeLabel } from '@daoyuan/release-presentation/domain/opening-preset-fields';
import type {
  ReviewSubmissionEntryRawTransport,
  ReviewSubmissionSectionTransport,
} from '@daoyuan/review/domain';
import { OpeningPresetDetails } from '@daoyuan/release-presentation/ui/OpeningPresetValues';
import { ConsumerReleaseTextFragment } from '@daoyuan/release-presentation/ui/client/ConsumerReleaseTextFragment';
import { Badge } from '@daoyuan/ui/badge';
import { EntryView } from '@daoyuan/review/ui/display/EntryView';
import { ReplacementEntryView } from '@daoyuan/review/ui/display/ReplacementEntryView';
import { reviewSubmissionStyleApiPath } from '@daoyuan/review/ui/routes';
import {
  RefreshActionButton,
} from '@daoyuan/ui/refresh-action-button';

import { reviewEntryKind } from '../kinds';
import { reviewEntryKindLabel } from '../kinds/labels';

import '@daoyuan/release-presentation/ui/workshop-modal.css';

type OpeningPresetSection = Extract<
  ReviewSubmissionSectionTransport,
  { kind: 'opening-preset' }
>;
type ReviewStyleSection = Extract<
  ReviewSubmissionSectionTransport,
  { kind: 'style' }
>;

/** Modal details are parsed by the data owner and passed in. The modal performs no requests. */
export type ReviewSubmissionModalDetail =
  | Readonly<{
      kind: 'entry';
      entryId: string;
      raw: ReviewSubmissionEntryRawTransport;
    }>
  | Readonly<{
      kind: 'opening-preset';
      entryId: string;
      preset: OpeningPresetSection['preset'];
    }>
  | Readonly<{ kind: 'style'; section: ReviewStyleSection }>;

export interface ReviewSubmissionModalProps {
  /** assetId → review preview dimensions from the asset section summary. Missing dimensions are allowed. */
  assetPreviewById: ReadonlyMap<string, { width: number; height: number }>;
  detail: ReviewSubmissionModalDetail | null;
  failed: boolean;
  onClose(): void;
  onRetry(): void;
  submissionId: string;
  /** List-row label used as the title fallback during loading or parse fallback. */
  title: string;
}

/** Review content modals share the package entry layout and styling. Characters and worldbooks include a media gallery and Markdown, using private review image routes. Regex and invalid content use structured/raw views. The modal performs no requests; its data owner supplies parsed content. */
export function ReviewSubmissionModal({
  assetPreviewById,
  detail,
  failed,
  onClose,
  onRetry,
  submissionId,
  title,
}: ReviewSubmissionModalProps) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();

  if (detail === null) {
    const label = failed ? title : translateCopy("reviewsubmissionmodal.loadingDetails");
    return (
      <ModalEntryLayout
        ariaLabel={label}
        dialogClassName="c-workshop-modal"
        onRequestClose={onClose}
        resetKey={`review-modal:${title}`}
        summaryClassName="c-workshop-modal__summary"
        summary={<EntryModalSummaryHead kindLabel={translateCopy("reviewsubmissionmodal.submittedContent")} title={label} />}
      >
        {failed ? (
          <div className="c-workshop-notice c-review-failure" data-tone="error" role="alert">
            <p>{translateCopy("reviewsubmissionmodal.detailsCouldNotBeLoaded")}</p>
            <RefreshActionButton label={translateCopy("reviewsubmissionmodal.reload")} onClick={onRetry} />
          </div>
        ) : (
          <p className="c-feedback-text" aria-live="polite" role="status">
            {translateCopy("reviewsubmissionmodal.loadingDetails")}</p>
        )}
      </ModalEntryLayout>
    );
  }

  if (detail.kind === 'opening-preset') {
    const { preset } = detail;
    return (
      <ModalEntryLayout
        ariaLabel={preset.displayName}
        dialogClassName="c-workshop-modal"
        onRequestClose={onClose}
        resetKey={`review-modal:preset:${detail.entryId}`}
        summaryClassName="c-workshop-modal__summary"
        summary={(
          <EntryModalSummaryHead kindLabel={translateCopy("reviewsubmissionmodal.openingPresets")} title={preset.displayName}>
            <Badge variant="outline">
              {preset.scope === 'complete'
                ? translateCopy("reviewsubmissionmodal.completeOpeningMode", { value1: openingModeLabel(preset.values.mode, locale) })
                : translateCopy("reviewsubmissionmodal.partialCombination")}
            </Badge>
          </EntryModalSummaryHead>
        )}
      >
        <OpeningPresetDetails preset={preset} />
      </ModalEntryLayout>
    );
  }

  if (detail.kind === 'style') {
    const { section } = detail;
    return (
      <ModalEntryLayout
        ariaLabel={section.path}
        dialogClassName="c-workshop-modal"
        onRequestClose={onClose}
        resetKey={`review-modal:style:${section.path}`}
        summaryClassName="c-workshop-modal__summary"
        summary={<EntryModalSummaryHead kindLabel={translateCopy("reviewsubmissionmodal.style")} title={section.path} />}
      >
        <ConsumerReleaseTextFragment
          caption={translateCopy("reviewsubmissionmodal.styleSourceBytes", { value1: String(section.sourceByteLength) })}
          nextOffset={null}
          onNext={() => {}}
          onPrevious={() => {}}
          pending={false}
          previousAvailable={false}
          source={section.preview}
        />
        {section.truncated ? (
          <p className="c-workshop-notice" data-tone="neutral">{translateCopy("reviewsubmissionmodal.onlyPartOfThisStyleIsShownOpenThe")}</p>
        ) : null}
        <div>
          <a
            href={reviewSubmissionStyleApiPath(submissionId, section.path)}
            rel="noopener"
            target="_blank"
          >
            {translateCopy("reviewsubmissionmodal.openCompleteStyleSource")}</a>
        </div>
      </ModalEntryLayout>
    );
  }

  const { raw } = detail;
  // An in-place replacement has no entry of its own: it presents its target and patch.
  if (raw.operation === 'replace') {
    return (
      <ModalEntryLayout
        ariaLabel={raw.target.entryId}
        dialogClassName="c-workshop-modal"
        onRequestClose={onClose}
        resetKey={`review-modal:entry:${raw.entryId}`}
        summaryClassName="c-workshop-modal__summary"
        summary={(
          <EntryModalSummaryHead kindLabel={reviewEntryKindLabel(raw.type, locale)} title={raw.target.entryId}>
            <div className="c-pub-entry-modal__badges">
              <Badge variant="outline">{translateCopy("reviewsubmissionmodal.inPlaceReplacement")}</Badge>
            </div>
          </EntryModalSummaryHead>
        )}
      >
        <ReplacementEntryView entry={raw} submissionId={submissionId} />
      </ModalEntryLayout>
    );
  }
  const modal = reviewEntryKind(raw.type).modal({ raw, submissionId, assetPreviewById, onClose });
  if (modal !== null) return modal;

  // If parsing fails, use the existing structured/raw JSON read-only view.
  return (
    <ModalEntryLayout
      ariaLabel={title}
      dialogClassName="c-workshop-modal"
      onRequestClose={onClose}
      resetKey={`review-modal:entry:${raw.entryId}`}
      summaryClassName="c-workshop-modal__summary"
      summary={<EntryModalSummaryHead kindLabel={translateCopy("reviewsubmissionmodal.entry")} title={title} />}
    >
      <EntryView entry={raw} submissionId={submissionId} />
    </ModalEntryLayout>
  );
}
