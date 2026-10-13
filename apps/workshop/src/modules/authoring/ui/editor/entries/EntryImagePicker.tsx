'use client';

import { ImageOff, ImagePlus, Plus } from 'lucide-react';
import {
  type DragEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react';

import type { WorkshopAuthoringAssetDescriptorV1 } from '@/modules/authoring/domain';
import {
  WorkshopModal,
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@/modules/shell/ui/WorkshopOverlay';
import { resolveRovingFocusIndex } from '@/modules/shell/ui/roving-focus';

import { draftAssetPreviewPath } from '../../api/asset-preview';
import { presentWorkshopAuthoringFailure } from '../../api/request';
import { pickImageFile } from '../assets/asset-files';
import { EntryImageQuickUpload } from './EntryImageQuickUpload';

/**
 * 触发器形态:
 * - `media`:卡片左侧的整幅预览,已选图铺满,未选图为虚线框。
 * - `add-tile`:缩略图分页条末尾的虚线添加格。
 * - `add-block`:空态下的整幅虚线添加框。
 * 三种形态共用同一个选择弹窗;传入 onQuickUpload 时触发器本身也接受拖放直传。
 */
export type EntryImagePickerVariant = 'media' | 'add-tile' | 'add-block';

export interface EntryImagePickerProps {
  ariaLabel: string;
  assets: readonly WorkshopAuthoringAssetDescriptorV1[];
  dialogTitle?: string;
  disabled: boolean;
  id: string;
  labelledBy?: string;
  onChange: (assetId: string | null) => void;
  onDirectUploadChange?: () => Promise<void>;
  onQuickUpload?: (
    file: File,
    onProgress: (percentage: number) => void,
  ) => Promise<string>;
  value: string | null;
  variant?: EntryImagePickerVariant;
}

export function EntryImagePicker({
  ariaLabel,
  assets,
  dialogTitle = '选择图片',
  disabled,
  id,
  labelledBy,
  onChange,
  onDirectUploadChange,
  onQuickUpload,
  value,
  variant = 'media',
}: EntryImagePickerProps) {
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const [dropPending, setDropPending] = useState(false);
  const [dropProgress, setDropProgress] = useState<number | null>(null);
  const [dropError, setDropError] = useState<string | null>(null);
  const uploadPendingRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const typeaheadRef = useRef({ query: '', timestamp: 0 });
  const dropDepth = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const selected = value ? assets.find((asset) => asset.assetId === value) ?? null : null;
  const selectedAssetIndex = value
    ? assets.findIndex((asset) => asset.assetId === value)
    : -1;
  const selectedOptionIndex = selectedAssetIndex >= 0 ? selectedAssetIndex + 1 : 0;
  const optionLabels = ['不使用图片', ...assets.map((asset) => `${asset.label} ${asset.path}`)];

  const choose = (assetId: string | null) => {
    if (uploadPendingRef.current) return;
    onChange(assetId);
    setOpen(false);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && uploadPendingRef.current) return;
    setOpen(nextOpen);
  };

  const handleUploadingChange = (nextUploading: boolean) => {
    uploadPendingRef.current = nextUploading;
    setUploading(nextUploading);
  };

  async function uploadDropped(file: File) {
    if (!onQuickUpload || disabled || dropPending) return;
    setDropPending(true);
    setDropProgress(0);
    setDropError(null);
    try {
      const assetId = await onQuickUpload(file, (nextProgress) => {
        if (mountedRef.current) setDropProgress(nextProgress);
      });
      if (!mountedRef.current) return;
      onChange(assetId);
      await onDirectUploadChange?.();
    } catch (error) {
      if (!mountedRef.current) return;
      setDropError(presentWorkshopAuthoringFailure(error, '图片上传失败'));
    } finally {
      if (mountedRef.current) {
        setDropPending(false);
        setDropProgress(null);
      }
    }
  }

  function handleTriggerDragEnter(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    dropDepth.current += 1;
    if (onQuickUpload && !disabled && !dropPending) setDropActive(true);
  }

  function handleTriggerDragOver(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
  }

  function handleTriggerDragLeave() {
    dropDepth.current = Math.max(0, dropDepth.current - 1);
    if (dropDepth.current === 0) setDropActive(false);
  }

  function handleTriggerDrop(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    dropDepth.current = 0;
    setDropActive(false);
    if (!onQuickUpload || disabled || dropPending) return;
    const picked = pickImageFile(event.dataTransfer.files);
    if (!picked) return;
    void uploadDropped(picked);
  }

  function focusOption(index: number): void {
    optionRefs.current[index]?.focus({ preventScroll: true });
  }

  function handleOptionKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number,
  ): void {
    const nextIndex = resolveRovingFocusIndex(
      event.key,
      currentIndex,
      optionLabels.length,
      'both',
    );
    if (nextIndex !== null) {
      event.preventDefault();
      focusOption(nextIndex);
      return;
    }
    if (
      event.key.length !== 1
      || event.altKey
      || event.ctrlKey
      || event.metaKey
    ) return;
    const now = Date.now();
    const previous = typeaheadRef.current;
    const query = `${now - previous.timestamp <= 700 ? previous.query : ''}${event.key}`
      .normalize('NFC')
      .toLocaleLowerCase();
    typeaheadRef.current = { query, timestamp: now };
    const orderedIndexes = Array.from(
      { length: optionLabels.length },
      (_, offset) => (currentIndex + offset + 1) % optionLabels.length,
    );
    const match = orderedIndexes.find((index) => (
      optionLabels[index]?.normalize('NFC').toLocaleLowerCase().startsWith(query)
    ));
    if (match === undefined) return;
    event.preventDefault();
    focusOption(match);
  }

  const triggerClassName = variant === 'media'
    ? `c-entries-picker__media${selected ? '' : ' c-entries-picker__media--empty'}${dropActive ? ' is-active' : ''}`
    : `c-entries-picker__add c-entries-picker__add--${variant === 'add-tile' ? 'tile' : 'block'}${dropActive ? ' is-active' : ''}`;

  const dropStatusLabel = dropProgress !== null && dropProgress < 100
    ? variant === 'add-tile'
      ? `${Math.round(dropProgress)}%`
      : `正在上传 ${Math.round(dropProgress)}%`
    : variant === 'add-tile'
      ? '…'
      : '正在处理…';

  return (
    <div className="c-entries-picker">
      <button
        type="button"
        id={id}
        className={triggerClassName}
        aria-label={labelledBy ? undefined : ariaLabel}
        aria-labelledby={labelledBy}
        aria-haspopup="dialog"
        aria-disabled={dropPending || undefined}
        disabled={disabled}
        onClick={() => {
          if (!dropPending) setOpen(true);
        }}
        onDragEnter={handleTriggerDragEnter}
        onDragOver={handleTriggerDragOver}
        onDragLeave={handleTriggerDragLeave}
        onDrop={handleTriggerDrop}
        ref={triggerRef}
      >
        {variant === 'media' ? (
          selected ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- authenticated preview URLs cannot pass through next/image. */}
              <img
                className="c-entries-picker__media-img"
                src={draftAssetPreviewPath(selected.previewTarget)}
                alt=""
                loading="lazy"
              />
              <span className="c-entries-picker__media-caption">
                <span className="c-entries-picker__media-name">{selected.label}</span>
                <span className="c-entries-picker__media-action">更换图片</span>
              </span>
            </>
          ) : (
            <span className="c-entries-picker__frame">
              <span className="c-entries-picker__frame-icon" aria-hidden="true">
                {value ? <ImageOff /> : <ImagePlus />}
              </span>
              <span className="c-entries-picker__frame-text">
                {value
                  ? <>找不到这张图片 <code className="c-mono">{value}</code></>
                  : onQuickUpload ? '选择或拖入图片' : '选择图片'}
              </span>
            </span>
          )
        ) : variant === 'add-tile' ? (
          <Plus className="c-entries-picker__add-glyph" aria-hidden="true" />
        ) : (
          <>
            <span className="c-entries-picker__frame-icon" aria-hidden="true">
              <ImagePlus />
            </span>
            <span className="c-entries-picker__frame-text">
              {onQuickUpload ? '点击添加或拖入图片' : '点击添加图片'}
            </span>
          </>
        )}
      </button>
      {dropPending ? (
        <span className="c-entries-picker__status" role="status">
          {dropStatusLabel}
        </span>
      ) : null}
      {dropError ? (
        <p
          className={`c-entries-picker__error${variant === 'add-tile' ? ' c-entries-picker__error--bubble' : ''}`}
          role="alert"
        >
          {dropError}
        </p>
      ) : null}
      <WorkshopModal open={open} onOpenChange={handleOpenChange}>
        <WorkshopModalContent
          showCloseButton={!uploading}
          onEscapeKeyDown={(event) => {
            if (uploadPendingRef.current) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (uploadPendingRef.current) event.preventDefault();
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            focusOption(selectedOptionIndex);
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (triggerRef.current?.isConnected) {
              triggerRef.current.focus({ preventScroll: true });
            }
          }}
        >
          <WorkshopOverlayHeader>
            <WorkshopModalTitle>{dialogTitle}</WorkshopModalTitle>
            <WorkshopModalDescription>
              {onQuickUpload ? '上传图片或选择已有图片。' : '选择已上传的图片。'}
            </WorkshopModalDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody>
            {onQuickUpload ? (
              <EntryImageQuickUpload
                disabled={disabled || uploading}
                onUpload={onQuickUpload}
                onUploadingChange={handleUploadingChange}
                onUploaded={choose}
              />
            ) : null}
            <div className="c-entries-picker__library-head">
              <strong>草稿图片库</strong>
              <span>{assets.length} 张</span>
            </div>
            <div
              aria-label="已上传的图片"
              aria-orientation="vertical"
              className="c-entries-picker__grid"
              role="listbox"
            >
              <button
                type="button"
                role="option"
                aria-selected={value === null}
                className="c-entries-picker__option c-entries-picker__option--clear"
                disabled={disabled || uploading}
                onClick={() => choose(null)}
                onKeyDown={(event) => handleOptionKeyDown(event, 0)}
                ref={(node) => {
                  optionRefs.current[0] = node;
                }}
                tabIndex={selectedOptionIndex === 0 ? 0 : -1}
              >
                <span className="c-entries-picker__option-empty">不使用图片</span>
              </button>
              {assets.map((asset, assetIndex) => (
                <button
                  key={asset.assetId}
                  type="button"
                  role="option"
                  aria-selected={value === asset.assetId}
                  className="c-entries-picker__option"
                  disabled={disabled || uploading}
                  onClick={() => choose(asset.assetId)}
                  onKeyDown={(event) => handleOptionKeyDown(event, assetIndex + 1)}
                  ref={(node) => {
                    optionRefs.current[assetIndex + 1] = node;
                  }}
                  tabIndex={selectedOptionIndex === assetIndex + 1 ? 0 : -1}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- authenticated preview URLs cannot pass through next/image. */}
                  <img
                    className="c-entries-picker__option-thumb"
                    src={draftAssetPreviewPath(asset.previewTarget)}
                    alt=""
                    loading="lazy"
                  />
                  <span className="c-entries-picker__option-name">{asset.label}</span>
                  <span className="c-entries-picker__option-path c-mono">{asset.path}</span>
                </button>
              ))}
            </div>
          </WorkshopOverlayBody>
        </WorkshopModalContent>
      </WorkshopModal>
    </div>
  );
}
