'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { ImageOff, ImagePlus, Plus } from 'lucide-react';
import {
  type DragEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react';

import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';
import {
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';
import { Dialog } from '@daoyuan/ui/dialog';
import { resolveRovingFocusIndex } from '@daoyuan/workshop-client/shell/roving-focus';

import { draftAssetPreviewPath } from '../../api/asset-preview';
import { imageUploadFailureStep } from '../../api/image-upload-step';
import { presentAuthoringFailureNotice, workshopAuthoringFailureDetails, type AuthoringFailureNotice } from '../../failures';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { pickImageFile } from '../assets/asset-files';
import { EntryImageQuickUpload } from './EntryImageQuickUpload';

/** Trigger variants: media fills the selected image or shows an empty dashed frame; add-tile is the trailing thumbnail tile; add-block fills the empty state. All variants share one picker. onQuickUpload also enables direct drag-and-drop upload. */
type FailureMessage = AuthoringFailureNotice<keyof typeof messages.en>;

type EntryImagePickerVariant = 'media' | 'add-tile' | 'add-block';

export interface EntryImagePickerProps<Slot = never> {
  ariaLabel: string;
  assets: readonly WorkshopAuthoringAssetDescriptorV1[];
  dialogTitle?: string;
  disabled: boolean;
  id: string;
  labelledBy?: string;
  /** A direct-drop upload finishing later names the slot it was dropped on. */
  onChange: (assetId: string | null, droppedOn?: Slot) => void;
  onDirectUploadChange?: () => Promise<void>;
  onQuickUpload?: (
    file: File,
    onProgress: (percentage: number) => void,
  ) => Promise<string>;
  /** What this picker currently edits; a direct drop reports it back with its late result. */
  slot?: Slot;
  value: string | null;
  publishedUrl?: string | undefined;
  variant?: EntryImagePickerVariant;
}

export function EntryImagePicker<Slot = never>({
  ariaLabel,
  assets,
  dialogTitle,
  disabled,
  id,
  labelledBy,
  onChange,
  onDirectUploadChange,
  onQuickUpload,
  slot,
  value,
  publishedUrl,
  variant = 'media',
}: EntryImagePickerProps<Slot>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  dialogTitle ??= translateCopy("entryimagepicker.selectImage");
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const [dropPending, setDropPending] = useState(false);
  const [dropProgress, setDropProgress] = useState<number | null>(null);
  const [dropError, setDropError] = useState<FailureMessage | null>(null);
  const dropErrorDetails = dropError !== null && 'error' in dropError
    ? workshopAuthoringFailureDetails(dropError.error, imageUploadFailureStep(dropError.error) ?? 'attach_image')
    : null;
  const renderedDropError = presentAuthoringFailureNotice(dropError, messages, locale);
  const uploadPendingRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const typeaheadRef = useRef({ query: '', timestamp: 0 });
  const dropDepth = useRef(0);
  const mountedRef = useRef(true);
  // Direct-drop uploads finish after later renders; apply them through the latest callbacks so edits made meanwhile survive.
  const onChangeRef = useRef(onChange);
  const onDirectUploadChangeRef = useRef(onDirectUploadChange);

  useEffect(() => {
    onChangeRef.current = onChange;
    onDirectUploadChangeRef.current = onDirectUploadChange;
  }, [onChange, onDirectUploadChange]);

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
  const optionLabels = [translateCopy("entryimagepicker.noImage"), ...assets.map((asset) => `${asset.label} ${asset.path}`)];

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

  function uploadDropped(file: File) {
    return runPromise(Effect.gen(function* () {
      if (!onQuickUpload || disabled || dropPending) return;
      const droppedOn = slot;
      setDropPending(true);
      setDropProgress(0);
      setDropError(null);
      return yield* Effect.gen(function* () {
        const assetId = yield* awaitPort(onQuickUpload(file, (nextProgress) => {
          if (mountedRef.current) setDropProgress(nextProgress);
        }));
        if (!mountedRef.current) return;
        onChangeRef.current(assetId, droppedOn);
        yield* awaitPort(onDirectUploadChangeRef.current?.());
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          if (!mountedRef.current) return;
          setDropError({ error, fallbackKey: "entryimagepicker.imageUploadFailed" });
        })),
        Effect.ensuring(Effect.sync(() => {
          if (mountedRef.current) {
            setDropPending(false);
            setDropProgress(null);
          }
        })),
      );
    }));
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
    ? `c-entries-picker__media${selected || publishedUrl ? '' : ' c-entries-picker__media--empty'}${dropActive ? ' is-active' : ''}`
    : `c-dropzone c-entries-picker__add c-entries-picker__add--${variant === 'add-tile' ? 'tile' : 'block'}${dropActive ? ' is-active' : ''}`;

  const dropStatusLabel = dropProgress !== null && dropProgress < 100
    ? variant === 'add-tile'
      ? `${Math.round(dropProgress)}%`
      : translateCopy("assetstylesworkspace.uploading", { value1: String(Math.round(dropProgress)) })
    : variant === 'add-tile'
      ? '…'
      : translateCopy("assetstylesworkspace.processing");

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
          selected || publishedUrl ? (
            <>
              {/* authenticated preview URLs cannot pass through next/image. */}
              <img
                className="c-entries-picker__media-img"
                src={selected ? draftAssetPreviewPath(selected.previewTarget) : publishedUrl}
                alt=""
                loading="lazy"
              />
              <span className="c-entries-picker__media-caption">
                {selected ? <span className="c-entries-picker__media-name">{selected.label}</span> : null}
                <span className="c-entries-picker__media-action">{translateCopy("entryimagepicker.changeImage")}</span>
              </span>
            </>
          ) : (
            <span className="c-dropzone c-entries-picker__frame">
              <span className="c-dropzone__icon" aria-hidden="true">
                {value ? <ImageOff /> : <ImagePlus />}
              </span>
              <span className="c-entries-picker__frame-text">
                {value
                  ? <>{translateCopy("entryimagepicker.imageNotFound")}<code className="c-mono">{value}</code></>
                  : onQuickUpload ? translateCopy("entryimagepicker.selectOrDropAnImage") : translateCopy("entryimagepicker.selectImage")}
              </span>
            </span>
          )
        ) : variant === 'add-tile' ? (
          <Plus className="c-entries-picker__add-glyph" aria-hidden="true" />
        ) : (
          <>
            <span className="c-dropzone__icon" aria-hidden="true">
              <ImagePlus />
            </span>
            <span className="c-entries-picker__frame-text">
              {onQuickUpload ? translateCopy("entryimagepicker.clickToAddOrDropAnImage") : translateCopy("entryimagepicker.clickToAddAnImage")}
            </span>
          </>
        )}
      </button>
      {dropPending ? (
        <span className="c-entries-picker__status" role="status">
          {dropStatusLabel}
        </span>
      ) : null}
      {dropError && variant === 'add-tile' ? (
        // The add tile has room only for a bubble; it keeps the same copyable report.
        <div className="c-entries-picker__error c-entries-picker__error--bubble" role="alert">
          <p className="c-entries-picker__error-text">{renderedDropError}</p>
          {dropErrorDetails ? <FailureDetails {...dropErrorDetails} compact /> : null}
        </div>
      ) : null}
      {dropError && variant !== 'add-tile' ? (
        <p className="c-entries-picker__error" role="alert">
          {renderedDropError}
        </p>
      ) : null}
      {dropErrorDetails && variant !== 'add-tile' ? <FailureDetails {...dropErrorDetails} /> : null}
      <Dialog open={open} onOpenChange={handleOpenChange}>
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
              {onQuickUpload ? translateCopy("entryimagepicker.uploadAnImageOrSelectAnExistingOne") : translateCopy("entryimagepicker.selectAnUploadedImage")}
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
              <strong>{translateCopy("entryimagepicker.draftImageLibrary")}</strong>
              <span>{assets.length} {translateCopy("entryimagepicker.images")}</span>
            </div>
            <div
              aria-label={translateCopy("entryimagepicker.uploadedImages")}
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
                <span className="c-entries-picker__option-empty">{translateCopy("entryimagepicker.noImage")}</span>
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
                  {/* authenticated preview URLs cannot pass through next/image. */}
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
      </Dialog>
    </div>
  );
}
