'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/editor/entries/messages';


import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@daoyuan/ui/button';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { Textarea } from '@daoyuan/ui/textarea';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@/modules/authoring/domain';
import {
  WORKSHOP_IMAGE_COMMENT_MAX_LENGTH,
  WORKSHOP_IMAGE_NAME_MAX_LENGTH,
  type DraftEntryV1,
} from '@/modules/content/domain';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

import { draftAssetPreviewPath } from '../../api/asset-preview';
import { EntryImagePicker } from './EntryImagePicker';
import { StringChips } from './KeywordChips';

type EntityContent = Extract<
  DraftEntryV1,
  { type: 'worldbook' }
>['content'];
type DraftSourceImage = EntityContent['images'][number];

interface EntryImagesEditorProps {
  assets: WorkshopAuthoringAssetsReadModelV1['assets'];
  disabled: boolean;
  idPrefix: string;
  images: EntityContent['images'];
  onChange: (images: EntityContent['images']) => void;
  onDirectUploadChange: () => Promise<void>;
  onQuickUpload: (
    file: File,
    onProgress: (percentage: number) => void,
  ) => Promise<string>;
}

function withoutEmptyComment(
  image: DraftSourceImage,
  comment: string,
): DraftSourceImage {
  if (comment.length > 0) return { ...image, comment };
  return {
    assetId: image.assetId,
    theme: image.theme,
    tags: image.tags,
  };
}

export function EntryImagesEditor({
  assets,
  disabled,
  idPrefix,
  images,
  onChange,
  onDirectUploadChange,
  onQuickUpload,
}: EntryImagesEditorProps) {
  const translateCopy = useTranslations(messages);
  const [page, setPage] = useState(0);
  const count = images.length;
  // External deletion can make the page invalid; clamp to the final page during rendering without additional state synchronization.
  const currentPage = count === 0 ? 0 : Math.min(page, count - 1);
  const image = count === 0 ? null : (images[currentPage] ?? null);

  const updateImage = (index: number, nextImage: DraftSourceImage) => {
    onChange(images.map((candidate, candidateIndex) => (
      candidateIndex === index ? nextImage : candidate
    )));
  };

  const moveImage = (index: number, offset: -1 | 1) => {
    const destination = index + offset;
    if (destination < 0 || destination >= images.length) return;
    const next = [...images];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(destination, 0, moved);
    onChange(next);
    // Follow the moved image to support consecutive reorder operations.
    setPage(destination);
  };

  const appendImage = (assetId: string | null) => {
    onChange([...images, { assetId, theme: 'default', tags: [] }]);
    setPage(count);
  };

  return (
    <section className="c-entries-images" aria-labelledby={`${idPrefix}-images-title`}>
      <div className="c-entries-images__head">
        <div className="c-entries-field-label-row">
          <h4 id={`${idPrefix}-images-title`}>{translateCopy("entryimageseditor.entryImages")}</h4>
          <WorkshopHelpHint label={translateCopy("entryimageseditor.entryImages")} size="compact">
            {translateCopy("entryimageseditor.theseImagesWillBePublishedWithTheEntryChange")}</WorkshopHelpHint>
        </div>
        {count > 0 ? (
          <span className="c-entries-images__count">{translateCopy("entryimageseditor.total", { value1: String(count) })}</span>
        ) : null}
      </div>
      {image === null ? (
        <EntryImagePicker
          variant="add-block"
          ariaLabel={translateCopy("entryimageseditor.addEntryImage")}
          assets={assets}
          dialogTitle={translateCopy("entryimageseditor.addEntryImage")}
          disabled={disabled}
          id={`${idPrefix}-image-add`}
          value={null}
          onQuickUpload={onQuickUpload}
          onChange={appendImage}
          onDirectUploadChange={onDirectUploadChange}
        />
      ) : (
        <>
          <div className="c-entries-images__strip" role="group" aria-label={translateCopy("entryimageseditor.entryImagePagination")}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={translateCopy("entryimageseditor.previousImage")}
              disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <ol className="c-entries-images__thumbs">
              {images.map((entry, index) => {
                const asset = entry.assetId
                  ? assets.find((candidate) => candidate.assetId === entry.assetId) ?? null
                  : null;
                return (
                  <li key={index}>
                    <button
                      type="button"
                      className="c-entries-images__thumb"
                      aria-current={index === currentPage ? 'page' : undefined}
                      aria-label={translateCopy("entryimageseditor.image", { value1: String(index + 1) })}
                      onClick={() => setPage(index)}
                    >
                      {asset ? (
                        /* eslint-disable-next-line @next/next/no-img-element -- authenticated preview URLs cannot pass through next/image. */
                        <img
                          src={draftAssetPreviewPath(asset.previewTarget)}
                          alt=""
                          loading="lazy"
                        />
                      ) : (
                        <span className="c-entries-images__thumb-index" aria-hidden="true">
                          {index + 1}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
              <li>
                <EntryImagePicker
                  variant="add-tile"
                  ariaLabel={translateCopy("entryimageseditor.addEntryImage")}
                  assets={assets}
                  dialogTitle={translateCopy("entryimageseditor.addEntryImage")}
                  disabled={disabled}
                  id={`${idPrefix}-image-add`}
                  value={null}
                  onQuickUpload={onQuickUpload}
                  onChange={appendImage}
                />
              </li>
            </ol>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={translateCopy("entryimageseditor.nextImage")}
              disabled={currentPage === count - 1}
              onClick={() => setPage(currentPage + 1)}
            >
              <ChevronRight aria-hidden="true" />
            </Button>
          </div>
          <article className="c-entries-image">
            <EntryImagePicker
              key={currentPage}
              variant="media"
              ariaLabel={translateCopy("entryimageseditor.entryImage", { value1: String(currentPage + 1) })}
              assets={assets}
              disabled={disabled}
              id={`${idPrefix}-image-${currentPage}-assetId`}
              value={image.assetId}
              onQuickUpload={onQuickUpload}
              onChange={(assetId) => updateImage(currentPage, { ...image, assetId })}
            />
            <div className="c-entries-image__body">
              <div className="c-entries-image__head">
                <h5 aria-live="polite">{translateCopy("entryimageseditor.imagePosition", { value1: String(currentPage + 1), value2: String(count) })}</h5>
                <div className="c-entries-image__actions">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={disabled || currentPage === 0}
                    aria-label={translateCopy("entryimageseditor.moveImageUp", { value1: String(currentPage + 1) })}
                    onClick={() => moveImage(currentPage, -1)}
                  >
                    {translateCopy("entryimageseditor.moveUp")}</Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={disabled || currentPage === count - 1}
                    aria-label={translateCopy("entryimageseditor.moveImageDown", { value1: String(currentPage + 1) })}
                    onClick={() => moveImage(currentPage, 1)}
                  >
                    {translateCopy("entryimageseditor.moveDown")}</Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={disabled}
                    aria-label={translateCopy("entryimageseditor.deleteImage", { value1: String(currentPage + 1) })}
                    onClick={() => onChange(images.filter((_, candidateIndex) => (
                      candidateIndex !== currentPage
                    )))}
                  >
                    {translateCopy("assetcardcontent.delete")}</Button>
                </div>
              </div>
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-image-${currentPage}-theme`}>
                  {translateCopy("entryimageseditor.theme")}</FieldLabel>
                <Input
                  id={`${idPrefix}-image-${currentPage}-theme`}
                  value={image.theme}
                  maxLength={WORKSHOP_IMAGE_NAME_MAX_LENGTH}
                  disabled={disabled}
                  placeholder={translateCopy("entryimageseditor.forExampleDefaultNight")}
                  onChange={(event) => updateImage(currentPage, {
                    ...image,
                    theme: event.currentTarget.value,
                  })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-image-${currentPage}-tags`}>
                  {translateCopy("entryimageseditor.tags")}</FieldLabel>
                <StringChips
                  id={`${idPrefix}-image-${currentPage}-tags`}
                  values={image.tags}
                  disabled={disabled}
                  itemLabel={translateCopy("entryimageseditor.tags")}
                  countLabel={translateCopy("tags2")}
                  maxLength={WORKSHOP_IMAGE_NAME_MAX_LENGTH}
                  placeholder={translateCopy("entryimageseditor.pressEnterToAddATag")}
                  onChange={(tags) => updateImage(currentPage, { ...image, tags: [...tags] })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-image-${currentPage}-comment`}>
                  {translateCopy("entryimageseditor.noteOptional")}</FieldLabel>
                <Textarea
                  id={`${idPrefix}-image-${currentPage}-comment`}
                  value={image.comment ?? ''}
                  maxLength={WORKSHOP_IMAGE_COMMENT_MAX_LENGTH}
                  disabled={disabled}
                  placeholder={translateCopy("entryimageseditor.describeTheImageSPurposeOrSetting")}
                  onChange={(event) => updateImage(
                    currentPage,
                    withoutEmptyComment(image, event.currentTarget.value),
                  )}
                />
              </Field>
            </div>
          </article>
        </>
      )}
    </section>
  );
}
