'use client';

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
  draftId: string;
  idPrefix: string;
  images: EntityContent['images'];
  onChange: (images: EntityContent['images']) => void;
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
  draftId,
  idPrefix,
  images,
  onChange,
  onQuickUpload,
}: EntryImagesEditorProps) {
  const updateImage = (index: number, image: DraftSourceImage) => {
    onChange(images.map((candidate, candidateIndex) => (
      candidateIndex === index ? image : candidate
    )));
  };

  const moveImage = (index: number, offset: -1 | 1) => {
    const destination = index + offset;
    if (destination < 0 || destination >= images.length) return;
    const next = [...images];
    const [image] = next.splice(index, 1);
    if (!image) return;
    next.splice(destination, 0, image);
    onChange(next);
  };

  return (
    <section className="c-entries-images" aria-labelledby={`${idPrefix}-images-title`}>
      <div className="c-entries-images__head">
        <div className="c-entries-field-label-row">
          <h4 id={`${idPrefix}-images-title`}>实体图片</h4>
          <WorkshopHelpHint label="实体图片">
            图片会按此顺序发布到 DaoyuanWorkshopAPI.images。
          </WorkshopHelpHint>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={() => onChange([
            ...images,
            { assetId: null, theme: 'default', tags: [] },
          ])}
        >
          添加图片
        </Button>
      </div>
      {images.length === 0 ? (
        <p className="c-entries-images__empty">当前实体没有图片。</p>
      ) : (
        <ol className="c-entries-images__list">
          {images.map((image, index) => (
            <li key={index} className="c-entries-image">
              <div className="c-entries-image__head">
                <h5>图片 {index + 1}</h5>
                <div className="c-entries-image__actions">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={disabled || index === 0}
                    aria-label={`上移图片 ${index + 1}`}
                    onClick={() => moveImage(index, -1)}
                  >
                    上移
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={disabled || index === images.length - 1}
                    aria-label={`下移图片 ${index + 1}`}
                    onClick={() => moveImage(index, 1)}
                  >
                    下移
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={disabled}
                    aria-label={`删除图片 ${index + 1}`}
                    onClick={() => onChange(images.filter((_, candidateIndex) => (
                      candidateIndex !== index
                    )))}
                  >
                    删除
                  </Button>
                </div>
              </div>
              <div className="c-entries-image__grid">
                <Field>
                  <FieldLabel id={`${idPrefix}-image-${index}-assetId-label`}>
                    图片资源
                  </FieldLabel>
                  <EntryImagePicker
                    id={`${idPrefix}-image-${index}-assetId`}
                    labelledBy={`${idPrefix}-image-${index}-assetId-label`}
                    ariaLabel={`图片 ${index + 1} 资源`}
                    draftId={draftId}
                    assets={assets}
                    value={image.assetId}
                    disabled={disabled}
                    onQuickUpload={onQuickUpload}
                    onChange={(assetId) => updateImage(index, { ...image, assetId })}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor={`${idPrefix}-image-${index}-theme`}>
                    Theme
                  </FieldLabel>
                  <Input
                    id={`${idPrefix}-image-${index}-theme`}
                    value={image.theme}
                    maxLength={WORKSHOP_IMAGE_NAME_MAX_LENGTH}
                    disabled={disabled}
                    placeholder="例如：default、night"
                    onChange={(event) => updateImage(index, {
                      ...image,
                      theme: event.currentTarget.value,
                    })}
                  />
                </Field>
              </div>
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-image-${index}-tags`}>
                  Tags
                </FieldLabel>
                <StringChips
                  id={`${idPrefix}-image-${index}-tags`}
                  values={image.tags}
                  disabled={disabled}
                  itemLabel="标签"
                  countLabel="个标签"
                  maxLength={WORKSHOP_IMAGE_NAME_MAX_LENGTH}
                  placeholder="回车添加标签"
                  onChange={(tags) => updateImage(index, { ...image, tags: [...tags] })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${idPrefix}-image-${index}-comment`}>
                  Comment（可选）
                </FieldLabel>
                <Textarea
                  id={`${idPrefix}-image-${index}-comment`}
                  value={image.comment ?? ''}
                  maxLength={WORKSHOP_IMAGE_COMMENT_MAX_LENGTH}
                  disabled={disabled}
                  placeholder="说明这张图片的用途或场景"
                  onChange={(event) => updateImage(
                    index,
                    withoutEmptyComment(image, event.currentTarget.value),
                  )}
                />
              </Field>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
