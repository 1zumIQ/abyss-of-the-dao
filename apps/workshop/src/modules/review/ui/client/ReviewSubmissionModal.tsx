'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/review/ui/client/messages';


import { ModalEntryLayout } from '@daoyuan/catalog/modal/entry';
import {
  MODAL_FRAME_ACTION_CLASS_NAME,
} from '@daoyuan/catalog/modal/frame';
import {
  ModalPortraitControls,
  projectCharacterModalImageGroups,
  projectDefaultModalImageGroups,
} from '@daoyuan/catalog/modal/portrait-controls';
import { ArrowRight } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';

import {
  regexEntrySchemaV1,
  worldbookEntitySchemaV1,
  type RegexEntryV1,
  type WorldbookEntityV1,
} from '@/modules/content/domain';
import { OPENING_MODE_LABELS } from '@/modules/content/domain/opening-preset-fields';
import type {
  ReviewSubmissionEntryRawTransportV1,
  ReviewSubmissionSectionTransportV2,
} from '@/modules/review/domain';
import { OpeningPresetDetails } from '@/modules/registry/ui/OpeningPresetValues';
import { SafeMarkdown } from '@/modules/registry/ui/SafeMarkdown';
import { ConsumerReleaseTextFragment } from '@/modules/registry/ui/client/release/ConsumerReleaseTextFragment';
import {
  renderWorkshopModalImage,
  renderWorkshopModalPreviewImage,
} from '@/modules/registry/ui/client/workshop-modal-images';
import { ReviewBadge as Badge } from '@/modules/review/ui/display/ReviewBadge';
import { EntryView } from '@/modules/review/ui/display/EntryView';
import {
  RefreshActionButton,
} from '@/modules/shell/ui/RefreshActionButton';

import '@/modules/registry/ui/workshop-modal.css';

type OpeningPresetSection = Extract<
  ReviewSubmissionSectionTransportV2,
  { kind: 'opening-preset' }
>;
type ReviewStyleSection = Extract<
  ReviewSubmissionSectionTransportV2,
  { kind: 'style' }
>;

/** Modal details are parsed by the data owner and passed in. The modal performs no requests. */
export type ReviewSubmissionModalDetail =
  | Readonly<{
      kind: 'entry';
      entryId: string;
      raw: ReviewSubmissionEntryRawTransportV1;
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

type ReviewModalImage = Readonly<{
  url: string;
  theme: string;
  tags: readonly string[];
  comment?: string;
  width?: number;
  height?: number;
}>;

function reviewAssetPreviewUrl(submissionId: string, assetId: string): string {
  return `/workshop/api/review/submissions/${submissionId}/assets/${assetId}/preview`;
}

function parseRegex(raw: ReviewSubmissionEntryRawTransportV1): RegexEntryV1 | null {
  if (raw.type !== 'regex') return null;
  const result = regexEntrySchemaV1.safeParse(raw.content);
  return result.success ? result.data : null;
}

function parseEntity(
  raw: ReviewSubmissionEntryRawTransportV1,
): WorldbookEntityV1 | null {
  if (raw.type === 'regex') return null;
  const result = worldbookEntitySchemaV1.safeParse(raw.content);
  return result.success ? result.data : null;
}

function ModalSummaryHead({
  badge,
  children,
  title,
}: Readonly<{
  badge: string;
  children?: ReactNode;
  title: string;
}>) {
  return (
    <header className="c-workshop-modal__header">
      <span className="c-workshop-modal__badge">{badge}</span>
      <h1 className="c-workshop-modal__title">{title}</h1>
      {children}
    </header>
  );
}

function EntrySummaryBadges({ entity }: Readonly<{ entity: WorldbookEntityV1 }>) {
  const translateCopy = useTranslations(messages);
  const { worldbook } = entity;
  const recursionSafe = worldbook.extensions.exclude_recursion === true
    && worldbook.extensions.prevent_recursion === true;
  return (
    <div className="c-pub-entry-modal__badges">
      <Badge variant={worldbook.enabled ? 'secondary' : 'destructive'}>
        {worldbook.enabled ? translateCopy("entrysummarybadges.enable") : translateCopy("entrysummarybadges.disable")}
      </Badge>
      {worldbook.constant ? <Badge variant="outline">{translateCopy("entrysummarybadges.alwaysActive")}</Badge> : null}
      {worldbook.selective ? <Badge variant="outline">{translateCopy("entrysummarybadges.selective")}</Badge> : null}
      {recursionSafe ? (
        <Badge variant="outline">{translateCopy("entrysummarybadges.recursionDisabled")}</Badge>
      ) : (
        <Badge variant="destructive">{translateCopy("entrysummarybadges.enableRecursiveActivation")}</Badge>
      )}
    </div>
  );
}

function EntrySettings({ entity }: Readonly<{ entity: WorldbookEntityV1 }>) {
  const translateCopy = useTranslations(messages);
  const { worldbook } = entity;
  return (
    <details className="c-pub-entry-detail__settings">
      <summary>{translateCopy("entrysettings.detailedSettings")}</summary>
      <dl className="c-facts">
        {worldbook.secondary_keys.length > 0 ? (
          <div className="c-facts__row">
            <dt>{translateCopy("entrysettings.secondaryKeywords")}</dt>
            <dd>{worldbook.secondary_keys.join('、')}</dd>
          </div>
        ) : null}
        {worldbook.comment === '' ? null : (
          <div className="c-facts__row">
            <dt>{translateCopy("entrysettings.note")}</dt>
            <dd>{worldbook.comment}</dd>
          </div>
        )}
        <div className="c-facts__row">
          <dt>{translateCopy("entrysettings.insertionOrder")}</dt>
          <dd>{worldbook.insertion_order}</dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("entrysettings.excludeRecursiveScan")}</dt>
          <dd>{worldbook.extensions.exclude_recursion ? translateCopy("entrysettings.on") : translateCopy("entrysettings.off")}</dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("entrysettings.preventRecursiveTriggering")}</dt>
          <dd>{worldbook.extensions.prevent_recursion ? translateCopy("entrysettings.on") : translateCopy("entrysettings.off")}</dd>
        </div>
        {worldbook.extensions.useProbability ? (
          <div className="c-facts__row">
            <dt>{translateCopy("entrysettings.activationProbability")}</dt>
            <dd>{worldbook.extensions.probability}%</dd>
          </div>
        ) : null}
      </dl>
    </details>
  );
}

function RegexSettings({ regex }: Readonly<{ regex: RegexEntryV1 }>) {
  const translateCopy = useTranslations(messages);
  const regexPlacementLabels: Readonly<
    Record<RegexEntryV1['placement'][number], string>
  > = {
    1: translateCopy("regexsettings.userInput"),
    2: translateCopy("regexsettings.aiOutput"),
    3: translateCopy("regexsettings.quickCommand"),
    5: translateCopy("regexsettings.worldbook"),
    6: translateCopy("regexsettings.reasoningContent"),
  };
  const min = regex.minDepth === null || regex.minDepth < 0
    ? translateCopy("regexsettings.unlimited")
    : String(regex.minDepth);
  const max = regex.maxDepth === null ? translateCopy("regexsettings.unlimited") : String(regex.maxDepth);

  return (
    <details className="c-pub-entry-detail__settings">
      <summary>{translateCopy("entrysettings.detailedSettings")}</summary>
      <dl className="c-facts">
        <div className="c-facts__row">
          <dt>{translateCopy("regexsettings.appliesTo")}</dt>
          <dd>
            {regex.placement
              .map((placement) => regexPlacementLabels[placement] ?? String(placement))
              .join('、')}
          </dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("regexsettings.depthRange")}</dt>
          <dd>{min} ~ {max}</dd>
        </div>
      </dl>
    </details>
  );
}

function RegexModalContent({ regex }: Readonly<{ regex: RegexEntryV1 }>) {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-pub-entry-detail">
      <div className="c-pub-entry-detail__field">
        <h2>{translateCopy("regexmodalcontent.findRegex")}</h2>
        <pre className="c-pub-content__source"><code>{regex.findRegex}</code></pre>
      </div>
      {regex.replaceString.length > 0 ? (
        <div className="c-pub-entry-detail__field">
          <h2>{translateCopy("regexmodalcontent.replaceWith")}</h2>
          <pre className="c-pub-content__source"><code>{regex.replaceString}</code></pre>
        </div>
      ) : null}
      <RegexSettings regex={regex} />
    </div>
  );
}

function EntryModalBody({
  entity,
  raw,
  submissionId,
}: Readonly<{
  entity: WorldbookEntityV1;
  raw: ReviewSubmissionEntryRawTransportV1;
  submissionId: string;
}>) {
  const translateCopy = useTranslations(messages);
  const { worldbook } = entity;
  return (
    <>
      {worldbook.content.length > 0 ? (
        <SafeMarkdown
          allowedImageUrls={[]}
          className="c-workshop-modal__markdown"
          fragmentIdPrefix={`review-modal-${raw.entryId}-`}
          source={worldbook.content}
        />
      ) : (
        <p className="c-workshop-modal__empty" role="status">{translateCopy("entrymodalbody.thisEntryHasNoContent")}</p>
      )}
      <EntrySettings entity={entity} />
      <div>
        <a
          href={`/workshop/api/review/submissions/${submissionId}/entries/${raw.entryId}`}
          rel="noopener"
          target="_blank"
        >
          {translateCopy("entrymodalbody.openCompleteEntryJson")}</a>
      </div>
    </>
  );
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
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const parsed = useMemo(() => {
    if (detail?.kind !== 'entry') return null;
    return {
      entity: parseEntity(detail.raw),
      regex: parseRegex(detail.raw),
    };
  }, [detail]);

  if (detail === null) {
    const label = failed ? title : translateCopy("reviewsubmissionmodal.loadingDetails");
    return (
      <ModalEntryLayout
        ariaLabel={label}
        dialogClassName="c-workshop-modal"
        onRequestClose={onClose}
        resetKey={`review-modal:${title}`}
        summaryClassName="c-workshop-modal__summary"
        summary={<ModalSummaryHead badge={translateCopy("reviewsubmissionmodal.submittedContent")} title={label} />}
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
          <ModalSummaryHead badge={translateCopy("reviewsubmissionmodal.openingPresets")} title={preset.displayName}>
            <Badge variant="outline">
              {preset.scope === 'complete'
                ? translateCopy("reviewsubmissionmodal.completeOpeningMode", { value1: String(OPENING_MODE_LABELS[preset.values.mode]) })
                : translateCopy("reviewsubmissionmodal.partialCombination")}
            </Badge>
          </ModalSummaryHead>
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
        summary={<ModalSummaryHead badge={translateCopy("reviewsubmissionmodal.style")} title={section.path} />}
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
            href={`/workshop/api/review/submissions/${submissionId}/styles/${section.path}`}
            rel="noopener"
            target="_blank"
          >
            {translateCopy("reviewsubmissionmodal.openCompleteStyleSource")}</a>
        </div>
      </ModalEntryLayout>
    );
  }

  const { raw } = detail;
  if (parsed?.entity) {
    const entity = parsed.entity;
    const images: readonly ReviewModalImage[] = entity.images.map((image) => {
      const dimensions = assetPreviewById.get(image.assetId);
      return {
        comment: image.comment,
        height: dimensions?.height,
        tags: image.tags,
        theme: image.theme,
        url: reviewAssetPreviewUrl(submissionId, image.assetId),
        width: dimensions?.width,
      };
    });
    const media = images.length > 0 ? {
      label: entity.displayName,
      placement: raw.type === 'worldbook' ? ('top' as const) : ('side' as const),
      groups: raw.type === 'character'
        ? projectCharacterModalImageGroups(images, locale)
        : projectDefaultModalImageGroups(images, locale),
      renderImage: renderWorkshopModalImage,
      renderControls: (
        controls: Parameters<typeof ModalPortraitControls>[0]['controls'],
        context: { isMobileViewport: boolean },
      ) => (
        <ModalPortraitControls
          controls={controls}
          isMobileViewport={context.isMobileViewport}
          renderPreviewImage={renderWorkshopModalPreviewImage}
        />
      ),
      fallback: (
        <span
          aria-label={translateCopy("reviewsubmissionmodal.imageUnavailable", { value1: String(entity.displayName) })}
          className="c-workshop-modal__image-fallback"
          role="img"
        >
          {entity.displayName.slice(0, 2)}
        </span>
      ),
    } : undefined;

    return (
      <ModalEntryLayout
        ariaLabel={entity.displayName}
        dialogClassName="c-workshop-modal"
        media={media}
        mobileRevealInSummary
        onRequestClose={onClose}
        resetKey={`review-modal:entry:${raw.entryId}`}
        summaryClassName="c-workshop-modal__summary"
        summary={({ canRevealContent, revealContent }) => (
          <>
            <ModalSummaryHead
              badge={raw.type === 'character' ? translateCopy("reviewsubmissionmodal.character") : translateCopy("regexsettings.worldbook")}
              title={entity.displayName}
            >
              <EntrySummaryBadges entity={entity} />
              {canRevealContent ? (
                <button
                  aria-label={translateCopy("reviewsubmissionmodal.expandEntryContent")}
                  className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-modal-entry__expand-action`}
                  title={translateCopy("reviewsubmissionmodal.expandEntryContent")}
                  type="button"
                  onClick={revealContent}
                >
                  <ArrowRight aria-hidden="true" />
                </button>
              ) : null}
            </ModalSummaryHead>
            {entity.worldbook.keys.length > 0 ? (
              <div className="c-pub-chip-row">
                {entity.worldbook.keys.map((keyword) => (
                  <span className="c-pub-chip" key={keyword}>{keyword}</span>
                ))}
              </div>
            ) : null}
          </>
        )}
      >
        <EntryModalBody entity={entity} raw={raw} submissionId={submissionId} />
      </ModalEntryLayout>
    );
  }

  if (parsed?.regex) {
    const regex = parsed.regex;
    return (
      <ModalEntryLayout
        ariaLabel={regex.scriptName}
        dialogClassName="c-workshop-modal"
        onRequestClose={onClose}
        resetKey={`review-modal:entry:${raw.entryId}`}
        summaryClassName="c-workshop-modal__summary"
        summary={(
          <ModalSummaryHead badge={translateCopy("reviewsubmissionmodal.regexScript")} title={regex.scriptName}>
            <div className="c-pub-entry-modal__badges">
              <Badge variant={regex.disabled ? 'destructive' : 'secondary'}>
                {regex.disabled ? translateCopy("entrysummarybadges.disable") : translateCopy("entrysummarybadges.enable")}
              </Badge>
              {regex.runOnEdit ? <Badge variant="outline">{translateCopy("reviewsubmissionmodal.runWhileEditing")}</Badge> : null}
              {regex.markdownOnly ? <Badge variant="outline">{translateCopy("reviewsubmissionmodal.markdownOnly")}</Badge> : null}
              {regex.promptOnly ? <Badge variant="outline">{translateCopy("reviewsubmissionmodal.promptOnly")}</Badge> : null}
            </div>
          </ModalSummaryHead>
        )}
      >
        <RegexModalContent regex={regex} />
      </ModalEntryLayout>
    );
  }

  // If parsing fails, use the existing structured/raw JSON read-only view.
  return (
    <ModalEntryLayout
      ariaLabel={title}
      dialogClassName="c-workshop-modal"
      onRequestClose={onClose}
      resetKey={`review-modal:entry:${raw.entryId}`}
      summaryClassName="c-workshop-modal__summary"
      summary={<ModalSummaryHead badge={translateCopy("reviewsubmissionmodal.entry")} title={title} />}
    >
      <EntryView entry={raw} submissionId={submissionId} />
    </ModalEntryLayout>
  );
}
