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
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopPatchedEntryContentSchemaAt,
} from '@daoyuan/domain/entry-content';
import {
  characterEntrySchemaV3,
  worldbookEntitySchemaV1,
  type WorldbookEntityV1,
} from '@daoyuan/domain/entry-content/kind-content';
import type { ReviewSubmissionEntryRawTransport } from '@daoyuan/review/domain';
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
import { ModalSummaryHead } from './modal-summary-head';

/**
 * An entity image as Review shows it: one of the submission's own assets, or
 * an image a patched target keeps from its published original, which Review
 * names but never loads.
 */
type ReviewEntityImage = Readonly<{
  theme: string;
  tags: readonly string[];
  comment?: string;
}> & (Readonly<{ assetId: string }> | Readonly<{ url: string }>);

/** An entity body whose images may include a patched target's published images. */
type ReviewEntity = Omit<WorldbookEntityV1, 'images'> & Readonly<{ images: readonly ReviewEntityImage[] }>;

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

function WorldbookEntryContent({
  entity,
  submissionId,
}: Readonly<{
  entity: ReviewEntity;
  submissionId: string;
}>) {
  const translateCopy = useTranslations(detailMessages);
  const worldbookPositionLabels = [
  translateCopy("worldbookpositionlabels.beforeCharacterDefinition"),
  translateCopy("worldbookpositionlabels.afterCharacterDefinition"),
  translateCopy("worldbookpositionlabels.beforeAuthorSNote"),
  translateCopy("worldbookpositionlabels.afterAuthorSNote"),
  translateCopy("worldbookpositionlabels.atSpecifiedDepth"),
  translateCopy("worldbookpositionlabels.beforeExampleMessages"),
  translateCopy("worldbookpositionlabels.afterExampleMessages"),
  translateCopy("worldbookpositionlabels.atSpecifiedOutlet"),
] as const;
  const { worldbook } = entity;
  const recursionSafe = worldbook.extensions.exclude_recursion === true
    && worldbook.extensions.prevent_recursion === true;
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
          <dd>{worldbookPositionLabels[worldbook.extensions.position]}</dd>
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
            <Badge variant="outline">{entity.images.length} {translateCopy("worldbookentrycontent.images")}</Badge>
          </div>
          <ul className="c-review-list">
            {entity.images.map((image, index) => ('assetId' in image ? (
              <li className="c-review-list__row" key={image.assetId}>
                <a
                  className="c-review-asset-link"
                  href={`/workshop/api/review/submissions/${submissionId}/assets/${image.assetId}/preview`}
                  rel="noopener"
                  target="_blank"
                >
                  {/* Reviewer auth must reach the private preview route; the image optimizer cannot forward it. */}
                  <img
                    alt={image.theme}
                    className="c-review-asset__thumb"
                    loading="lazy"
                    src={`/workshop/api/review/submissions/${submissionId}/assets/${image.assetId}/preview`}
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

function EntrySummaryBadges({ entity }: Readonly<{ entity: WorldbookEntityV1 }>) {
  const translateCopy = useTranslations(modalMessages);
  const { worldbook } = entity;
  const recursionSafe = worldbook.extensions.exclude_recursion === true
    && worldbook.extensions.prevent_recursion === true;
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

function EntrySettings({ entity }: Readonly<{ entity: WorldbookEntityV1 }>) {
  const translateCopy = useTranslations(modalMessages);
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

function EntryModalBody({
  entity,
  raw,
  submissionId,
}: Readonly<{
  entity: WorldbookEntityV1;
  raw: ReviewSubmissionEntryRawTransport;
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
          href={`/workshop/api/review/submissions/${submissionId}/entries/${raw.entryId}`}
          rel="noopener"
          target="_blank"
        >
          {translateCopy("entrymodalbody.openCompleteEntryJson")}</a>
      </div>
    </>
  );
}

export type EntityPresentation = Readonly<{
  label: string;
  imagePlacement: 'top' | 'side';
  groupImages: typeof projectCharacterModalImageGroups;
  badge(translateCopy: (key: 'reviewsubmissionmodal.character' | 'regexsettings.worldbook') => string): string;
}>;

function EntityModal({
  assetPreviewById,
  badge,
  entity,
  groupImages,
  imagePlacement,
  onClose,
  raw,
  submissionId,
}: ReviewEntryModalProps & EntityPresentation & Readonly<{ entity: WorldbookEntityV1 }>) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(modalMessages);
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
          <ModalSummaryHead
            badge={badge(translateCopy)}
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

function parseEntity(content: unknown, kind: string): WorldbookEntityV1 | null {
  const schema = kind === 'character'
    ? characterEntrySchemaV3
    : worldbookEntitySchemaV1;
  const result = schema.safeParse(content);
  return result.success ? result.data : null;
}

/**
 * A submitted entity body, or the patched result of an in-place replacement,
 * whose images may still be its target's published images.
 */
function parseEntityBody(content: unknown, kind: 'worldbook' | 'character'): ReviewEntity | null {
  const submitted = parseEntity(content, kind);
  if (submitted !== null) return submitted;
  const patched = workshopPatchedEntryContentSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, kind, 'authored')
    .safeParse(content);
  return patched.success ? patched.data as ReviewEntity : null;
}

/** Worldbook and Character entries share the entity body, media gallery and Markdown. */
export function entityReviewKind(
  presentation: EntityPresentation & Readonly<{ kind: 'worldbook' | 'character' }>,
): ReviewEntryKind {
  return {
    label: presentation.label,
    detail(entry, submissionId) {
      const entity = parseEntityBody(entry.content, presentation.kind);
      return entity === null ? null : <WorldbookEntryContent entity={entity} submissionId={submissionId} />;
    },
    modal(props) {
      const entity = parseEntity(props.raw.content, props.raw.type);
      return entity === null ? null : <EntityModal {...props} {...presentation} entity={entity} />;
    },
  };
}
