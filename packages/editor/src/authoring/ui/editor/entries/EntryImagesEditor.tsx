'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef, useState } from 'react';

import { Button } from '@daoyuan/ui/button';
import { Field, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { Textarea } from '@daoyuan/ui/textarea';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@daoyuan/editor/authoring/domain';
import { IMAGE_COMMENT_MAX_LENGTH, IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { HelpHint } from '@daoyuan/ui/help-hint';

import { draftAssetPreviewPath } from '../../api/asset-preview';
import { EntryImagePicker } from './EntryImagePicker';
import { StringChips } from '@daoyuan/editor/ui/components/keyword-chips';
import type { EditorEntityImages } from './kinds/behavior';

type DraftSourceImage = EditorEntityImages[number];

interface EntryImagesEditorProps {
  assets: WorkshopAuthoringAssetsReadModelV1['assets'];
  disabled: boolean;
  idPrefix: string;
  images: EditorEntityImages;
  onChange: (images: EditorEntityImages) => void;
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
  const { comment: _comment, ...rest } = image;
  return rest;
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
  // Each edit replaces an image object. Recording the replacements lets a late
  // direct-drop upload follow its image instead of the position it occupied.
  const replacementsRef = useRef(new WeakMap<DraftSourceImage, DraftSourceImage>());

  const updateImage = (index: number, nextImage: DraftSourceImage) => {
    const previous = images[index];
    if (previous && previous !== nextImage) replacementsRef.current.set(previous, nextImage);
    onChange(images.map((candidate, candidateIndex) => (
      candidateIndex === index ? nextImage : candidate
    )));
  };

  const replaceAsset = (target: DraftSourceImage, assetId: string | null) => {
    let current = target;
    for (
      let next = replacementsRef.current.get(current);
      next !== undefined;
      next = replacementsRef.current.get(current)
    ) current = next;
    const index = images.indexOf(current);
    // The image was deleted or replaced while its upload was running.
    if (index < 0) return;
    if ('url' in current) {
      const { url: _url, ...metadata } = current;
      updateImage(index, { ...metadata, assetId });
    } else {
      updateImage(index, { ...current, assetId });
    }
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
          <HelpHint label={translateCopy("entryimageseditor.entryImages")} size="compact">
            {translateCopy("entryimageseditor.theseImagesWillBePublishedWithTheEntryChange")}</HelpHint>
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
                const asset = 'assetId' in entry && entry.assetId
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
                        /* authenticated preview URLs cannot pass through next/image. */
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
              slot={image}
              value={'assetId' in image ? image.assetId : null}
              publishedUrl={'url' in image ? image.url : undefined}
              onQuickUpload={onQuickUpload}
              onChange={(assetId, droppedOn = image) => replaceAsset(droppedOn, assetId)}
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
                  {...codePointLimit(IMAGE_NAME_MAX_LENGTH)}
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
                  maxLength={IMAGE_NAME_MAX_LENGTH}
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
                  {...codePointLimit(IMAGE_COMMENT_MAX_LENGTH)}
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
