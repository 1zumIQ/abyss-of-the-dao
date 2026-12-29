import { truncateCodePoints } from '@daoyuan/schema/text';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { ModalEntryLayout } from '@daoyuan/modal/entry';
import { MODAL_FRAME_ACTION_CLASS_NAME } from '@daoyuan/modal/frame';
import {
  ModalPortraitControls,
  type projectCharacterModalImageGroups,
} from '@daoyuan/modal/portrait-controls';
import { ArrowRight } from 'lucide-react';

import {
  workshopEntryContentSchemaAt,
  workshopPatchedEntryContentSchema,
  type WorkshopEntryContent,
  type WorkshopPatchedEntryContent,
} from '@daoyuan/domain/entry-content';
import { worldbookRecursionDisabled, type WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import type { ReviewAddedEntryRawTransport } from '@daoyuan/review/domain';
import { reviewSubmissionAssetPreviewApiPath, reviewSubmissionEntryApiPath } from '@daoyuan/review/ui/routes';
import { worldbookPositionLabels } from '@daoyuan/release-presentation/domain/worldbook-positions';
import { EntryModalSummaryHead } from '@daoyuan/release-presentation/ui/EntryModalSummaryHead';
import {
  entryEnabledBadgeVariant,
  entryRecursionBadgeVariant,
} from '@daoyuan/release-presentation/ui/entry-badge-tones';
import { SafeMarkdown } from '@daoyuan/release-presentation/ui/SafeMarkdown';
import {
  renderWorkshopModalImage,
  renderWorkshopModalPreviewImage,
} from '@daoyuan/release-presentation/ui/client/workshop-modal-images';
import { Badge } from '@daoyuan/ui/badge';

import { messages as modalMessages } from '../client/messages';
import { messages as detailMessages } from '../display/messages';
import type { ReviewEntryKind, ReviewEntryModalProps } from './behavior';
import { reviewEntryKindLabel } from './labels';

type SubmittedEntity = WorkshopEntryContent<WorkshopEntityEntryKind, 'released'>;
type ReviewEntity = WorkshopPatchedEntryContent<WorkshopEntityEntryKind, 'authored'>;

function KeywordRow({
  label,
  keywords,
}: Readonly<{ label: string; keywords: readonly string[] }>) {
  const translateCopy = useTranslations(detailMessages);
  return (
    <div className="c-facts__row">
      <dt>{label}</dt>
      <dd>
        {keywords.length === 0 ? translateCopy("relationspanel.none") : (
          <span className="c-pub-chip-row">
            {keywords.map((keyword) => (
              <span className="c-pub-chip" key={keyword}>{keyword}</span>
            ))}
          </span>
        )}
      </dd>
    </div>
  );
}

function MvuScopeFact({ scope }: Readonly<{ scope: SubmittedEntity['mvuScope'] }>) {
  const translateCopy = useTranslations(detailMessages);
  return scope ? (
    <div className="c-facts__row">
      <dt>{translateCopy("fields.mvuScope")}</dt>
      <dd>{translateCopy(`fields.mvuScope.${scope}`)}</dd>
    </div>
  ) : null;
}

function WorldbookEntryContent({
  entity,
  submissionId,
}: Readonly<{
  entity: ReviewEntity;
  submissionId: string;
}>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(detailMessages);
  const { worldbook } = entity;
  const recursionSafe = worldbookRecursionDisabled(worldbook.extensions);
  return (
    <>
      <div className="c-review-subsection__head">
        <h3>{entity.displayName}</h3>
        <div className="c-review-section__badges">
          <Badge variant={entryEnabledBadgeVariant(worldbook.enabled)}>
            {worldbook.enabled ? translateCopy("worldbookentrycontent.enable") : translateCopy("worldbookentrycontent.disable")}
          </Badge>
          {worldbook.constant ? <Badge variant="outline">{translateCopy("worldbookentrycontent.alwaysActive")}</Badge> : null}
          {worldbook.selective ? <Badge variant="outline">{translateCopy("worldbookentrycontent.selective")}</Badge> : null}
          <Badge variant="outline">{translateCopy("worldbookentrycontent.regex")}</Badge>
          <Badge variant={entryRecursionBadgeVariant(recursionSafe)}>
            {recursionSafe
              ? translateCopy("worldbookentrycontent.recursionDisabled")
              : translateCopy("worldbookentrycontent.enableRecursiveActivation")}
          </Badge>
        </div>
      </div>

      <dl className="c-facts">
        <MvuScopeFact scope={entity.mvuScope} />
        <KeywordRow keywords={worldbook.keys} label={translateCopy("worldbookentrycontent.primaryKeywords")} />
        <KeywordRow keywords={worldbook.secondary_keys} label={translateCopy("worldbookentrycontent.secondaryKeywords")} />
        {worldbook.comment === '' ? null : (
          <div className="c-facts__row">
            <dt>{translateCopy("worldbookentrycontent.note")}</dt>
            <dd>{worldbook.comment}</dd>
          </div>
        )}
        <div className="c-facts__row">
          <dt>{translateCopy("worldbookentrycontent.insertionPosition")}</dt>
          <dd>{worldbookPositionLabels(locale)[worldbook.extensions.position]}</dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("worldbookentrycontent.insertionOrder")}</dt>
          <dd>{worldbook.insertion_order}</dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("worldbookentrycontent.excludeRecursiveScan")}</dt>
          <dd>{worldbook.extensions.exclude_recursion ? translateCopy("worldbookentrycontent.on") : translateCopy("worldbookentrycontent.off")}</dd>
        </div>
        <div className="c-facts__row">
          <dt>{translateCopy("worldbookentrycontent.preventRecursiveTriggering")}</dt>
          <dd>{worldbook.extensions.prevent_recursion ? translateCopy("worldbookentrycontent.on") : translateCopy("worldbookentrycontent.off")}</dd>
        </div>
        {worldbook.extensions.useProbability ? (
          <div className="c-facts__row">
            <dt>{translateCopy("worldbookentrycontent.activationProbability")}</dt>
            <dd>{worldbook.extensions.probability}%</dd>
          </div>
        ) : null}
      </dl>

      <div className="c-review-subsection">
        <div className="c-review-subsection__head">
          <h3>{translateCopy("worldbookentrycontent.content")}</h3>
        </div>
        <pre className="c-review-source"><code>{worldbook.content}</code></pre>
      </div>

      {entity.images.length === 0 ? null : (
        <div className="c-review-subsection">
          <div className="c-review-subsection__head">
            <h3>{translateCopy("worldbookentrycontent.image")}</h3>
            <Badge variant="outline">
              {entity.images.length} {translateCopy(entity.images.length === 1 ? "worldbookentrycontent.imagesOne" : "worldbookentrycontent.images")}
            </Badge>
          </div>
          <ul className="c-review-list">
            {entity.images.map((image, index) => ('assetId' in image ? (
              <li className="c-review-list__row" key={image.assetId}>
                <a
                  className="c-review-asset-link"
                  href={reviewSubmissionAssetPreviewApiPath(submissionId, image.assetId)}
                  rel="noopener"
                  target="_blank"
                >
                  {/* Reviewer auth must reach the private preview route; the image optimizer cannot forward it. */}
                  <img
                    alt={image.theme}
                    className="c-review-asset__thumb"
                    loading="lazy"
                    src={reviewSubmissionAssetPreviewApiPath(submissionId, image.assetId)}
                  />
                  <span>{image.theme}</span>
                </a>
              </li>
            ) : (
              // A patched target's published image is named, never fetched from the reviewer's browser.
              <li className="c-review-list__row" key={`url:${index}:${image.url}`}>
                <span>{image.theme}</span>
                <code className="c-mono">{image.url}</code>
              </li>
            )))}
          </ul>
        </div>
      )}
    </>
  );
}

function EntrySummaryBadges({ entity }: Readonly<{ entity: SubmittedEntity }>) {
  const translateCopy = useTranslations(modalMessages);
  const { worldbook } = entity;
  const recursionSafe = worldbookRecursionDisabled(worldbook.extensions);
  return (
    <div className="c-pub-entry-modal__badges">
      <Badge variant={entryEnabledBadgeVariant(worldbook.enabled)}>
        {worldbook.enabled ? translateCopy("entrysummarybadges.enable") : translateCopy("entrysummarybadges.disable")}
      </Badge>
      {worldbook.constant ? <Badge variant="outline">{translateCopy("entrysummarybadges.alwaysActive")}</Badge> : null}
      {worldbook.selective ? <Badge variant="outline">{translateCopy("entrysummarybadges.selective")}</Badge> : null}
      <Badge variant={entryRecursionBadgeVariant(recursionSafe)}>
        {recursionSafe
          ? translateCopy("entrysummarybadges.recursionDisabled")
          : translateCopy("entrysummarybadges.enableRecursiveActivation")}
      </Badge>
    </div>
  );
}

function EntrySettings({ entity }: Readonly<{ entity: SubmittedEntity }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(modalMessages);
  const { worldbook } = entity;
  return (
    <details className="c-pub-entry-detail__settings">
      <summary>{translateCopy("entrysettings.detailedSettings")}</summary>
      <dl className="c-facts">
        <MvuScopeFact scope={entity.mvuScope} />
        {worldbook.secondary_keys.length > 0 ? (
          <div className="c-facts__row">
            <dt>{translateCopy("entrysettings.secondaryKeywords")}</dt>
            <dd>{worldbook.secondary_keys.join(locale === 'zh' ? '、' : ', ')}</dd>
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

function EntryModalBody({
  entity,
  raw,
  submissionId,
}: Readonly<{
  entity: SubmittedEntity;
  raw: ReviewAddedEntryRawTransport;
  submissionId: string;
}>) {
  const translateCopy = useTranslations(modalMessages);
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
          href={reviewSubmissionEntryApiPath(submissionId, raw.entryId)}
          rel="noopener"
          target="_blank"
        >
          {translateCopy("entrymodalbody.openCompleteEntryJson")}</a>
      </div>
    </>
  );
}

export type EntityPresentation = Readonly<{
  kind: WorkshopEntityEntryKind;
  imagePlacement: 'top' | 'side';
  groupImages: typeof projectCharacterModalImageGroups;
}>;

function EntityModal({
  assetPreviewById,
  entity,
  groupImages,
  imagePlacement,
  kind,
  onClose,
  raw,
  submissionId,
}: ReviewEntryModalProps & EntityPresentation & Readonly<{ entity: SubmittedEntity }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(modalMessages);
  const images = entity.images.map((image) => {
    const dimensions = assetPreviewById.get(image.assetId);
    return {
      comment: image.comment,
      height: dimensions?.height,
      tags: image.tags,
      theme: image.theme,
      url: reviewSubmissionAssetPreviewApiPath(submissionId, image.assetId),
      width: dimensions?.width,
    };
  });
  const media = images.length > 0 ? {
    label: entity.displayName,
    placement: imagePlacement,
    groups: groupImages(images, locale),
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
        {truncateCodePoints(entity.displayName, 2)}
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
          <EntryModalSummaryHead
            kindLabel={reviewEntryKindLabel(kind, locale)}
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
          </EntryModalSummaryHead>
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

function parseSubmittedEntity(entry: ReviewAddedEntryRawTransport, kind: WorkshopEntityEntryKind) {
  return workshopEntryContentSchemaAt(entry.contentVersion, 'released', kind).safeParse(entry.content);
}

/** Worldbook and Character entries share the entity body, media gallery and Markdown. */
export function entityReviewKind(
  presentation: EntityPresentation,
): ReviewEntryKind {
  return {
    detail(entry, submissionId) {
      const entity = entry.operation === 'add'
        ? parseSubmittedEntity(entry, presentation.kind)
        : workshopPatchedEntryContentSchema(presentation.kind, 'authored').safeParse(entry.content);
      return entity.success ? <WorldbookEntryContent entity={entity.data} submissionId={submissionId} /> : null;
    },
    modal(props) {
      const entity = parseSubmittedEntity(props.raw, presentation.kind);
      return entity.success ? <EntityModal {...props} {...presentation} entity={entity.data} /> : null;
    },
  };
}
