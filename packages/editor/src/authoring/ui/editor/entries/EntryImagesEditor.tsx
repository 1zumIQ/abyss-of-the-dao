'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { codePointLength } from '@daoyuan/schema/text';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Trash2 } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';

import { Button } from '@daoyuan/ui/button';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { Input } from '@daoyuan/ui/input';
import { Textarea } from '@daoyuan/ui/textarea';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@daoyuan/editor/authoring/domain';
import { IMAGE_COMMENT_MAX_LENGTH, IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';

import { draftAssetPreviewPath } from '../../api/asset-preview';
import { EntryImagePicker } from './EntryImagePicker';
import { FieldLabel, TagsInput, Tip } from './kinds/field-ui';
import type { EditorEntityImages, EntryImageUpload } from './kinds/behavior';

type DraftSourceImage = EditorEntityImages[number];

interface EntryImagesEditorProps {
  assets: WorkshopAuthoringAssetsReadModelV1['assets'];
  disabled: boolean;
  /** The entry's name, for the picker title. */
  entryName?: string;
  idPrefix: string;
  images: EditorEntityImages;
  onChange: (images: EditorEntityImages) => void;
  onDirectUploadChange: () => Promise<void>;
  onQuickUpload: EntryImageUpload;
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
  entryName = '',
  idPrefix,
  images,
  onChange,
  onDirectUploadChange,
  onQuickUpload,
}: EntryImagesEditorProps) {
  const t = useTranslations(messages);
  const [page, setPage] = useState(0);
  const count = images.length;
  // External deletion can make the page invalid; clamp to the final page during rendering without additional state synchronization.
  const currentPage = count === 0 ? 0 : Math.min(page, count - 1);
  const image = count === 0 ? null : (images[currentPage] ?? null);
  // Each edit replaces an image object. Recording the replacements lets a late
  // direct-drop upload follow its image instead of the position it occupied.
  const replacementsRef = useRef(new WeakMap<DraftSourceImage, DraftSourceImage>());
  const assetOf = (image: DraftSourceImage) => (
    'assetId' in image && image.assetId
      ? assets.find((candidate) => candidate.assetId === image.assetId) ?? null
      : null
  );
  const attachedAssetIds = useMemo(() => new Set(
    images.flatMap((image) => ('assetId' in image && image.assetId ? [image.assetId] : [])),
  ), [images]);
  const titleId = `${idPrefix}-images-title`;
  const addTitle = entryName.trim()
    ? t('fields.pickerAddTitle', { value1: entryName.trim() })
    : t('fields.pickerAddTitleUnnamed');
  const addDescription = count > 0
    ? t('fields.pickerAddDescription', { value1: String(count) })
    : t('fields.pickerAddDescriptionEmpty');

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

  const appendImages = (assetIds: readonly (string | null)[]) => {
    if (assetIds.length === 0) return;
    onChange([...images, ...assetIds.map((assetId) => ({ assetId, theme: 'default', tags: [] }))]);
    setPage(count);
  };

  const addPicker = (variant: 'add-tile' | 'add-block') => (
    <EntryImagePicker
      variant={variant}
      ariaLabel={t('fields.addImage')}
      assets={assets}
      attachedAssetIds={attachedAssetIds}
      dialogTitle={addTitle}
      dialogDescription={addDescription}
      disabled={disabled}
      id={`${idPrefix}-image-add`}
      tooltip={variant === 'add-tile' ? t('fields.addImagesTip') : undefined}
      value={null}
      onQuickUpload={onQuickUpload}
      onChange={(assetId) => appendImages([assetId])}
      onAdd={appendImages}
      onDirectUploadChange={variant === 'add-block' ? onDirectUploadChange : undefined}
    />
  );

  const comment = image?.comment ?? '';
  const tagCount = image?.tags.length ?? 0;

  return (
    <section className="c-entries-images c-sec" aria-labelledby={titleId}>
      <div className="c-entries-images__head">
        <div className="c-entries-field-label-row c-label">
          <h4 id={titleId}>{t('fields.images')}</h4>
          <HelpHint label={t('fields.images')} size="compact">{t('fields.imagesHelp')}</HelpHint>
        </div>
        {count > 0 ? (
          <span className="c-entries-images__count">{t('fields.imageCount', { value1: String(count) })}</span>
        ) : null}
      </div>
      {image === null ? addPicker('add-block') : (
        <>
          <div className="c-entries-images__strip" role="group" aria-label={t('fields.imagePages')}>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('fields.previousImage')}
              disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
            >
              <ChevronLeft aria-hidden="true" />
            </Button>
            <ol className="c-entries-images__thumbs">
              {images.map((entry, index) => {
                const asset = assetOf(entry);
                return (
                  <li key={index}>
                    <Tip content={t('fields.imageTileTip', {
                      value1: String(index + 1),
                      value2: asset?.label ?? t('fields.imageEmpty'),
                    })}
                    >
                      <button
                        type="button"
                        className="c-entries-images__thumb"
                        aria-current={index === currentPage ? 'page' : undefined}
                        aria-label={t('fields.imageLabel', { value1: String(index + 1) })}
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
                    </Tip>
                  </li>
                );
              })}
              <li>{addPicker('add-tile')}</li>
            </ol>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t('fields.nextImage')}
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
              ariaLabel={t('fields.changeImageNumber', { value1: String(currentPage + 1) })}
              assets={assets}
              dialogTitle={t('fields.changeImageNumber', { value1: String(currentPage + 1) })}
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
                <h5 aria-live="polite">{t('fields.imagePosition', { value1: String(currentPage + 1), value2: String(count) })}</h5>
                <div className="c-entries-image__actions">
                  <Tip content={t('fields.moveUp')}>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      disabled={disabled || currentPage === 0}
                      aria-label={t('fields.moveImageUp', { value1: String(currentPage + 1) })}
                      onClick={() => moveImage(currentPage, -1)}
                    >
                      <ChevronUp aria-hidden="true" />
                    </Button>
                  </Tip>
                  <Tip content={t('fields.moveDown')}>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      disabled={disabled || currentPage === count - 1}
                      aria-label={t('fields.moveImageDown', { value1: String(currentPage + 1) })}
                      onClick={() => moveImage(currentPage, 1)}
                    >
                      <ChevronDown aria-hidden="true" />
                    </Button>
                  </Tip>
                  <Tip content={t('fields.deleteImage')}>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      className="c-ed-danger"
                      disabled={disabled}
                      aria-label={t('fields.deleteImageNumber', { value1: String(currentPage + 1) })}
                      onClick={() => onChange(images.filter((_, candidateIndex) => (
                        candidateIndex !== currentPage
                      )))}
                    >
                      <Trash2 aria-hidden="true" />
                    </Button>
                  </Tip>
                </div>
              </div>
              <div className="c-field">
                <FieldLabel label={t('fields.theme')} htmlFor={`${idPrefix}-image-${currentPage}-theme`} />
                <Input
                  id={`${idPrefix}-image-${currentPage}-theme`}
                  value={image.theme}
                  {...codePointLimit(IMAGE_NAME_MAX_LENGTH)}
                  disabled={disabled}
                  placeholder={t('fields.themePlaceholder')}
                  onChange={(event) => updateImage(currentPage, {
                    ...image,
                    theme: event.currentTarget.value,
                  })}
                />
              </div>
              <div className="c-field">
                <FieldLabel
                  as="div"
                  label={t('fields.tags')}
                  aside={tagCount === 1
                    ? t('fields.tagCountOne', { value1: '1' })
                    : t('fields.tagCountMany', { value1: String(tagCount) })}
                />
                <TagsInput
                  id={`${idPrefix}-image-${currentPage}-tags`}
                  values={image.tags}
                  disabled={disabled}
                  maxLength={IMAGE_NAME_MAX_LENGTH}
                  placeholder={t('fields.tagPlaceholder')}
                  inputLabel={t('fields.addTag')}
                  removeLabel={(value) => t('fields.removeTag', { value1: value })}
                  onChange={(tags) => updateImage(currentPage, { ...image, tags: [...tags] })}
                />
              </div>
              <div className="c-field">
                <FieldLabel
                  label={t('fields.noteOptional')}
                  htmlFor={`${idPrefix}-image-${currentPage}-comment`}
                  aside={t('fields.characterCount', {
                    value1: String(codePointLength(comment)),
                    value2: String(IMAGE_COMMENT_MAX_LENGTH),
                  })}
                />
                <Textarea
                  id={`${idPrefix}-image-${currentPage}-comment`}
                  className="c-image-note"
                  rows={2}
                  value={comment}
                  {...codePointLimit(IMAGE_COMMENT_MAX_LENGTH)}
                  disabled={disabled}
                  placeholder={t('fields.notePlaceholder')}
                  onChange={(event) => updateImage(
                    currentPage,
                    withoutEmptyComment(image, event.currentTarget.value),
                  )}
                />
              </div>
            </div>
          </article>
        </>
      )}
    </section>
  );
}
