'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { replacementLabel } from '@daoyuan/domain/entry-content/facts';
import { EntryChangeFrame } from '@daoyuan/release-presentation/ui/client/entry-preview/EntryChanges';
import { EntryModalFrame, type PreviewWork } from '@daoyuan/release-presentation/ui/client/entry-preview/EntryModalFrame';
import { OpeningPresetModal } from '@daoyuan/release-presentation/ui/client/entry-preview/OpeningPresetModal';
import { StyleFileModal } from '@daoyuan/release-presentation/ui/client/entry-preview/StyleFileModal';
import { LeadingBadge } from '@daoyuan/release-presentation/ui/client/entry-preview/entry-parts';
import type {
  ReviewSubmissionEntryRawTransport,
  ReviewSubmissionSectionTransport,
} from '@daoyuan/review/domain';
import { InvalidEntryContent } from '@daoyuan/review/ui/display/InvalidEntryContent';
import { ReplacementEntryView } from '@daoyuan/review/ui/display/ReplacementEntryView';
import { reviewSubmissionEntryApiPath, reviewSubmissionStyleApiPath } from '@daoyuan/review/ui/routes';
import {
  RefreshActionButton,
} from '@daoyuan/ui/refresh-action-button';
import { FileText } from 'lucide-react';

import { reviewEntryKind } from '../kinds';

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
  /** The row's label, the title while the content is not read or cannot be. */
  title: string;
  /** The submitted release, as the page names it. */
  work: PreviewWork;
}

/** Submitted content in the previews of the package page, with Review's private image routes and links to the raw source. It performs no requests; its data owner supplies parsed content. */
export function ReviewSubmissionModal({
  assetPreviewById,
  detail,
  failed,
  onClose,
  onRetry,
  submissionId,
  title,
  work,
}: ReviewSubmissionModalProps) {
  const translateCopy = useTranslations(messages);

  if (detail === null) {
    return (
      <EntryModalFrame
        badges={<LeadingBadge icon={FileText}>{translateCopy("reviewsubmissionmodal.submittedContent")}</LeadingBadge>}
        title={failed ? title : translateCopy("reviewsubmissionmodal.loadingDetails")}
        resetKey={`review-modal:${title}`}
        onClose={onClose}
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
      </EntryModalFrame>
    );
  }

  if (detail.kind === 'opening-preset') {
    return (
      <OpeningPresetModal
        resetKey={`review-modal:preset:${detail.entryId}`}
        onClose={onClose}
        preset={detail.preset}
      />
    );
  }

  if (detail.kind === 'style') {
    const { section } = detail;
    return (
      <StyleFileModal
        resetKey={`review-modal:style:${section.path}`}
        onClose={onClose}
        path={section.path}
        css={section.preview}
        wholeByteLength={section.truncated ? section.sourceByteLength : undefined}
        footer={(
          <>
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
          </>
        )}
      />
    );
  }

  const { raw } = detail;
  const frame = {
    resetKey: `review-modal:entry:${raw.entryId}`,
    onClose,
    footer: (
      <div>
        <a href={reviewSubmissionEntryApiPath(submissionId, raw.entryId)} rel="noopener" target="_blank">
          {translateCopy("entrymodalbody.openCompleteEntryJson")}</a>
      </div>
    ),
  };
  // An in-place replacement has no entry of its own: it presents its target and patch.
  if (raw.operation === 'replace') {
    return (
      <EntryChangeFrame
        {...frame}
        kind={raw.type}
        source={{ work, entryId: raw.entryId, targetEntryId: raw.target.entryId }}
        targetName={raw.effect.status === 'original-unavailable' ? null : replacementLabel(raw.type, raw.effect.original)}
      >
        <ReplacementEntryView entry={raw} submissionId={submissionId} />
      </EntryChangeFrame>
    );
  }
  const added = { ...frame, source: { work, entryId: raw.entryId } };
  return reviewEntryKind(raw.type).modal({ raw, submissionId, assetPreviewById, frame: added }) ?? (
    <EntryModalFrame {...added} kind={raw.type} title={title}><InvalidEntryContent content={raw.content} /></EntryModalFrame>
  );
}
