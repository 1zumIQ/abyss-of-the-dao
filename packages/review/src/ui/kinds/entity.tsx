import {
  workshopEntryContentSchemaAt,
  workshopPatchedEntryContentSchema,
  type WorkshopEntryContent,
  type WorkshopPatchedEntryContent,
} from '@daoyuan/domain/entry-content';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/facts';
import { useTranslations } from '@daoyuan/i18n/react';
import {
  EntityBadges,
  EntityEntryModal,
  InjectionSettings,
} from '@daoyuan/release-presentation/ui/client/entry-preview/EntityEntry';
import { readsAsMarkdown } from '@daoyuan/release-presentation/domain/entry-text';
import { EntryText } from '@daoyuan/release-presentation/ui/client/entry-preview/EntryText';
import { Fact, KeywordPanel } from '@daoyuan/release-presentation/ui/client/entry-preview/entry-parts';
import { reviewSubmissionAssetPreviewApiPath } from '@daoyuan/review/ui/routes';
import { Badge } from '@daoyuan/ui/badge';

import { messages } from '../display/messages';
import type { ReviewEntryKind, ReviewEntryModalProps } from './behavior';
import { EntryHeading } from './EntryHeading';
import { ExactText } from './ExactText';

type SubmittedEntity = WorkshopEntryContent<WorkshopEntityEntryKind, 'released'>;
type PatchedEntityContent = WorkshopPatchedEntryContent<WorkshopEntityEntryKind, 'authored'>;

/** Images of an entry's text are not part of the submission, so its text shows none. */
const NO_TEXT_IMAGES: readonly string[] = [];

function MvuScopeFact({ scope }: Readonly<{ scope: SubmittedEntity['mvuScope'] }>) {
  const translateCopy = useTranslations(messages);
  return scope ? <Fact label={translateCopy('fields.mvuScope')}>{translateCopy(`fields.mvuScope.${scope}`)}</Fact> : null;
}

/** A text that does not read as Markdown shows exactly already. */
function ExactContent({ source }: Readonly<{ source: string }>) {
  return readsAsMarkdown(source) ? <ExactText of="content" source={source} /> : null;
}

function EntityImages({ images, submissionId }: Readonly<{ images: PatchedEntityContent['images']; submissionId: string }>) {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-review-subsection">
      <div className="c-review-subsection__head">
        <h3>{translateCopy("worldbookentrycontent.image")}</h3>
        <Badge variant="outline">
          {images.length} {translateCopy(images.length === 1 ? "worldbookentrycontent.imagesOne" : "worldbookentrycontent.images")}
        </Badge>
      </div>
      <ul className="c-review-list">
        {images.map((image, index) => ('assetId' in image ? (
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
  );
}

function PatchedEntity({ entity, entryId, submissionId }: Readonly<{
  entity: PatchedEntityContent;
  entryId: string;
  submissionId: string;
}>) {
  const { displayName, images, mvuScope, worldbook } = entity;
  return (
    <>
      <EntryHeading name={displayName}><EntityBadges worldbook={worldbook} /></EntryHeading>
      <KeywordPanel keywords={worldbook.keys} />
      <InjectionSettings name={displayName} worldbook={worldbook}><MvuScopeFact scope={mvuScope} /></InjectionSettings>
      <EntryText allowedImageUrls={NO_TEXT_IMAGES} fragmentIdPrefix={`review-entry-${entryId}-`} source={worldbook.content} />
      <ExactContent source={worldbook.content} />
      {images.length === 0 ? null : <EntityImages images={images} submissionId={submissionId} />}
    </>
  );
}

function EntityModal({ assetPreviewById, entity, frame, kind, raw, submissionId }: ReviewEntryModalProps & Readonly<{
  entity: SubmittedEntity;
  kind: WorkshopEntityEntryKind;
}>) {
  const images = entity.images.map(({ assetId, comment, tags, theme }) => ({
    ...assetPreviewById.get(assetId),
    comment,
    tags,
    theme,
    url: reviewSubmissionAssetPreviewApiPath(submissionId, assetId),
  }));
  return (
    <EntityEntryModal
      {...frame}
      kind={kind}
      name={entity.displayName}
      worldbook={entity.worldbook}
      images={images}
      textImages={NO_TEXT_IMAGES}
      fragmentIdPrefix={`review-modal-${raw.entryId}-`}
      footer={<><ExactContent source={entity.worldbook.content} />{frame.footer}</>}
      injectionFacts={<MvuScopeFact scope={entity.mvuScope} />}
    />
  );
}

/** Worldbook and Character entries share the entity body, media gallery and Markdown. */
export function entityReviewKind(kind: WorkshopEntityEntryKind): ReviewEntryKind {
  return {
    patched(content, entryId, submissionId) {
      const entity = workshopPatchedEntryContentSchema(kind, 'authored').safeParse(content);
      return entity.success ? <PatchedEntity entity={entity.data} entryId={entryId} submissionId={submissionId} /> : null;
    },
    modal(props) {
      const entity = workshopEntryContentSchemaAt(props.raw.contentVersion, 'released', kind).safeParse(props.raw.content);
      return entity.success ? <EntityModal {...props} entity={entity.data} kind={kind} /> : null;
    },
  };
}
