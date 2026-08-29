'use client';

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
  const [page, setPage] = useState(0);
  const count = images.length;
  // 删除等外部收缩可能让页码越界,渲染时收敛到末页,不引入额外的状态同步。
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
    // 视图跟随被移动的图片,便于连续调整顺序。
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
          <h4 id={`${idPrefix}-images-title`}>条目图片</h4>
          <WorkshopHelpHint label="条目图片" size="compact">
            图片会按此顺序随作品发布并对外提供。
          </WorkshopHelpHint>
        </div>
        {count > 0 ? (
          <span className="c-entries-images__count">共 {count} 张</span>
        ) : null}
      </div>
      {image === null ? (
        <EntryImagePicker
          variant="add-block"
          ariaLabel="添加条目图片"
          assets={assets}
          dialogTitle="添加条目图片"
          disabled={disabled}
          id={`${idPrefix}-image-add`}
          value={null}
          onQuickUpload={onQuickUpload}
          onChange={appendImage}
          onDirectUploadChange={onDirectUploadChange}
        />
      ) : (
        <>
          <div className="c-entries-images__strip" role="group" aria-label="条目图片分页">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="上一张图片"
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
                      aria-label={`第 ${index + 1} 张图片`}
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
                  ariaLabel="添加条目图片"
                  assets={assets}
                  dialogTitle="添加条目图片"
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
              aria-label="下一张图片"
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
              ariaLabel={`条目图片 ${currentPage + 1}`}
              assets={assets}
              disabled={disabled}
              id={`${idPrefix}-image-${currentPage}-assetId`}
              value={image.assetId}
              onQuickUpload={onQuickUpload}
              onChange={(assetId) => updateImage(currentPage, { ...image, assetId })}
            />
            <div className="c-entries-image__body">
              <div className="c-entries-image__head">
                <h5 aria-live="polite">图片 {currentPage + 1} / {count}</h5>
                <div className="c-entries-image__actions">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={disabled || currentPage === 0}
                    aria-label={`上移图片 ${currentPage + 1}`}
                    onClick={() => moveImage(currentPage, -1)}
                  >
                    上移
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={disabled || currentPage === count - 1}
                    aria-label={`下移图片 ${currentPage + 1}`}
                    onClick={() => moveImage(currentPage, 1)}
                  >
                    下移
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={disabled}
                    aria-label={`删除图片 ${currentPage + 1}`}
                    onClick={() => onChange(images.filter((_, candidateIndex) => (
                      candidateIndex !== currentPage
                    )))}
                  >
                    删除
                  </Button>
                </div>
              </div>
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-image-${currentPage}-theme`}>
                  Theme
                </FieldLabel>
                <Input
                  id={`${idPrefix}-image-${currentPage}-theme`}
                  value={image.theme}
                  maxLength={WORKSHOP_IMAGE_NAME_MAX_LENGTH}
                  disabled={disabled}
                  placeholder="例如：default、night"
                  onChange={(event) => updateImage(currentPage, {
                    ...image,
                    theme: event.currentTarget.value,
                  })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-image-${currentPage}-tags`}>
                  Tags
                </FieldLabel>
                <StringChips
                  id={`${idPrefix}-image-${currentPage}-tags`}
                  values={image.tags}
                  disabled={disabled}
                  itemLabel="标签"
                  countLabel="个标签"
                  maxLength={WORKSHOP_IMAGE_NAME_MAX_LENGTH}
                  placeholder="回车添加标签"
                  onChange={(tags) => updateImage(currentPage, { ...image, tags: [...tags] })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-image-${currentPage}-comment`}>
                  Comment（可选）
                </FieldLabel>
                <Textarea
                  id={`${idPrefix}-image-${currentPage}-comment`}
                  value={image.comment ?? ''}
                  maxLength={WORKSHOP_IMAGE_COMMENT_MAX_LENGTH}
                  disabled={disabled}
                  placeholder="说明这张图片的用途或场景"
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
