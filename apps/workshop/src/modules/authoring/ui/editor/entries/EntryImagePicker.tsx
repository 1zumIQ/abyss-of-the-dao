'use client';

import {
  type KeyboardEvent,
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
import { EntryImageQuickUpload } from './EntryImageQuickUpload';

export interface EntryImagePickerProps {
  ariaLabel: string;
  assets: readonly WorkshopAuthoringAssetDescriptorV1[];
  disabled: boolean;
  draftId: string;
  id: string;
  labelledBy?: string;
  onChange: (assetId: string | null) => void;
  onQuickUpload?: (
    file: File,
    onProgress: (percentage: number) => void,
  ) => Promise<string>;
  value: string | null;
}

export function EntryImagePicker({
  ariaLabel,
  assets,
  disabled,
  draftId,
  id,
  labelledBy,
  onChange,
  onQuickUpload,
  value,
}: EntryImagePickerProps) {
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const uploadPendingRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const typeaheadRef = useRef({ query: '', timestamp: 0 });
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

  return (
    <div className="c-entries-picker">
      <button
        type="button"
        id={id}
        className="c-entries-picker__current"
        aria-label={labelledBy ? undefined : ariaLabel}
        aria-labelledby={labelledBy}
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => setOpen(true)}
        ref={triggerRef}
      >
        {selected ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- authenticated preview URLs cannot pass through next/image. */}
            <img
              className="c-entries-picker__thumb"
              src={draftAssetPreviewPath(draftId, selected.assetId)}
              alt=""
              loading="lazy"
            />
            <span className="c-entries-picker__name">{selected.label}</span>
          </>
        ) : (
          <span className="c-entries-picker__empty">
            {value ? <>找不到这张图片 <code className="c-mono">{value}</code></> : '选择图片'}
          </span>
        )}
      </button>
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
            <WorkshopModalTitle>选择图片</WorkshopModalTitle>
            <WorkshopModalDescription>
              上传新图片，或从草稿图片库中选择。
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
                    src={draftAssetPreviewPath(draftId, asset.assetId)}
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
