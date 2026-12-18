'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { ImageOff, ImagePlus, Plus } from 'lucide-react';
import {
  type DragEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';

import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';

import { draftAssetPreviewPath } from '../../api/asset-preview';
import { imageUploadFailureStep } from '../../api/image-upload-step';
import { presentAuthoringFailureNotice, workshopAuthoringFailureDetails, type AuthoringFailureNotice } from '../../failures';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { pickImageFile } from '../assets/asset-files';
import { ImageLibraryPicker } from '../assets/ImageLibraryPicker';
import type { EntryImageUpload } from './kinds/behavior';
import { Tip, TipText } from './kinds/field-ui';

/**
 * Trigger variants: media fills the selected image or shows an empty dashed
 * frame; add-tile is the trailing thumbnail tile; add-block fills the empty
 * state. Add variants pick several images in the dialog, the media variant one.
 * onQuickUpload also enables direct drag-and-drop upload on the trigger.
 */
type FailureMessage = AuthoringFailureNotice<keyof typeof messages.en>;


type EntryImagePickerVariant = 'media' | 'add-tile' | 'add-block';
type Asset = WorkshopAuthoringAssetDescriptorV1;

export interface EntryImagePickerProps<Slot = never> {
  ariaLabel: string;
  assets: readonly Asset[];
  /** Add variants: images already in the entry, shown as added. */
  attachedAssetIds?: ReadonlySet<string>;
  dialogTitle?: string;
  dialogDescription?: string;
  disabled: boolean;
  id: string;
  labelledBy?: string;
  /** Add variants: the picked or uploaded images, in the order they were picked. */
  onAdd?: (assetIds: readonly string[]) => void;
  /** A direct-drop upload finishing later names the slot it was dropped on. */
  onChange: (assetId: string | null, droppedOn?: Slot) => void;
  onDirectUploadChange?: () => Promise<void>;
  onQuickUpload?: EntryImageUpload;
  /** What this picker currently edits; a direct drop reports it back with its late result. */
  slot?: Slot;
  /** Tooltip of the trigger. */
  tooltip?: ReactNode;
  value: string | null;
  /** A replaced entry's image that is still the original's published file, not a Draft asset. */
  publishedUrl?: string | undefined;
  variant?: EntryImagePickerVariant;
}

/** Every file of a list that may be a supported image. */
function pickImageFiles(files: ArrayLike<File> | null | undefined): File[] {
  if (!files) return [];
  return Array.from(files).filter((file) => pickImageFile([file]) === file);
}

export function EntryImagePicker<Slot = never>({
  ariaLabel,
  assets,
  attachedAssetIds,
  dialogTitle,
  dialogDescription,
  disabled,
  id,
  labelledBy,
  onAdd,
  onChange,
  onDirectUploadChange,
  onQuickUpload,
  slot,
  tooltip,
  value,
  publishedUrl,
  variant = 'media',
}: EntryImagePickerProps<Slot>) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const multi = variant !== 'media';
  dialogTitle ??= t('fields.changeImage');
  dialogDescription ??= onQuickUpload
    ? multi ? t('fields.pickerAddDescriptionEmpty') : t('fields.pickerChangeDescription')
    : t('fields.pickerLibraryOnly');
  const [open, setOpen] = useState(false);
  const [uploading, setUploading] = useState<Readonly<{ index: number; total: number; percent: number }> | null>(null);
  const [uploadError, setUploadError] = useState<FailureMessage | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [dropPending, setDropPending] = useState(false);
  const [dropProgress, setDropProgress] = useState<number | null>(null);
  const [dropError, setDropError] = useState<FailureMessage | null>(null);
  const dropErrorDetails = dropError !== null && 'error' in dropError
    ? workshopAuthoringFailureDetails(dropError.error, imageUploadFailureStep(dropError.error) ?? 'attach_image')
    : null;
  const uploadErrorDetails = uploadError !== null && 'error' in uploadError
    ? workshopAuthoringFailureDetails(uploadError.error, imageUploadFailureStep(uploadError.error) ?? 'attach_image')
    : null;
  const renderedDropError = presentAuthoringFailureNotice(dropError, messages, locale);
  const renderedUploadError = presentAuthoringFailureNotice(uploadError, messages, locale);
  const uploadPendingRef = useRef(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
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

  const current = value ? assets.find((asset) => asset.assetId === value) ?? null : null;
  const lockedByUpload = uploading !== null;

  const openDialog = () => {
    if (dropPending) return;
    setUploadError(null);
    setOpen(true);
  };

  const confirm = (picked: readonly string[]) => {
    if (uploadPendingRef.current || picked.length === 0) return;
    if (multi && onAdd) onAdd(picked);
    else onChange(picked[0] ?? null);
    setOpen(false);
  };

  function uploadFiles(files: readonly File[], folder: string) {
    return runPromise(Effect.gen(function* () {
      if (!onQuickUpload || disabled || uploadPendingRef.current || files.length === 0) return;
      const batch = multi ? files : files.slice(0, 1);
      uploadPendingRef.current = true;
      setUploadError(null);
      const uploaded: string[] = [];
      return yield* Effect.gen(function* () {
        for (const [index, file] of batch.entries()) {
          setUploading({ index: index + 1, total: batch.length, percent: 0 });
          const assetId = yield* awaitPort(onQuickUpload(file, (percent) => {
            if (mountedRef.current) setUploading({ index: index + 1, total: batch.length, percent });
          }, folder));
          uploaded.push(assetId);
        }
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          if (mountedRef.current) setUploadError({ error, fallbackKey: 'fields.pickerUploadFailed' });
        })),
        Effect.ensuring(Effect.sync(() => {
          uploadPendingRef.current = false;
          if (!mountedRef.current) return;
          setUploading(null);
          if (uploaded.length === 0) return;
          if (multi && onAdd) onAdd(uploaded);
          else onChange(uploaded[0] ?? null);
          // A failure partway keeps the dialog open with its report; the finished uploads are already added.
          if (uploaded.length === batch.length) setOpen(false);
        })),
      );
    }));
  }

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
          setDropError({ error, fallbackKey: 'entryimagepicker.imageUploadFailed' });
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

  const triggerClassName = variant === 'media'
    ? `c-entries-picker__media${current || publishedUrl ? '' : ' c-entries-picker__media--empty'}${dropActive ? ' is-active' : ''}`
    : `c-dropzone c-entries-picker__add c-entries-picker__add--${variant === 'add-tile' ? 'tile' : 'block'}${dropActive ? ' is-active' : ''}`;

  const dropStatusLabel = dropProgress !== null && dropProgress < 100
    ? variant === 'add-tile'
      ? `${Math.round(dropProgress)}%`
      : t('assetstylesworkspace.uploading', { value1: String(Math.round(dropProgress)) })
    : variant === 'add-tile'
      ? '…'
      : t('assetstylesworkspace.processing');

  const trigger = (
    <button
      type="button"
      id={id}
      className={triggerClassName}
      aria-label={labelledBy ? undefined : ariaLabel}
      aria-labelledby={labelledBy}
      aria-haspopup="dialog"
      aria-disabled={dropPending || undefined}
      disabled={disabled}
      onClick={openDialog}
      onDragEnter={handleTriggerDragEnter}
      onDragOver={(event) => event.preventDefault()}
      onDragLeave={handleTriggerDragLeave}
      onDrop={handleTriggerDrop}
      ref={triggerRef}
    >
      {variant === 'media' ? (
        current || publishedUrl ? (
          <>
            {/* authenticated preview URLs cannot pass through next/image. */}
            <img
              className="c-entries-picker__media-img"
              src={current ? draftAssetPreviewPath(current.previewTarget) : publishedUrl}
              alt=""
              loading="lazy"
            />
            <span className="c-entries-picker__media-caption">
              {current ? <span className="c-entries-picker__media-name">{current.label}</span> : null}
              <span className="c-entries-picker__media-action">{t('fields.changeImage')}</span>
            </span>
          </>
        ) : (
          <span className="c-dropzone c-entries-picker__frame">
            <span className="c-dropzone__icon" aria-hidden="true">
              {value ? <ImageOff /> : <ImagePlus />}
            </span>
            <span className="c-entries-picker__frame-text">
              {value
                ? <>{t('fields.pickerImageNotFound')}<code className="c-mono">{value}</code></>
                : onQuickUpload ? t('fields.addImageBlock') : t('fields.addImageBlockNoUpload')}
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
            {onQuickUpload ? t('fields.addImageBlock') : t('fields.addImageBlockNoUpload')}
          </span>
        </>
      )}
    </button>
  );
  const triggerTip = tooltip ?? (variant === 'media' && current
    ? <TipText title={current.label}><code>{current.path}</code></TipText>
    : null);

  const uploadStatus = uploading
    ? uploading.percent < 100
      ? t('fields.pickerUploading', {
        value1: String(uploading.index),
        value2: String(uploading.total),
        value3: String(Math.round(uploading.percent)),
      })
      : t('fields.pickerProcessing')
    : null;

  return (
    <div className="c-entries-picker">
      {triggerTip ? <Tip content={triggerTip}>{trigger}</Tip> : trigger}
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
      <ImageLibraryPicker
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && uploadPendingRef.current) return;
          setOpen(nextOpen);
        }}
        mode={multi ? 'add' : 'replace'}
        assets={assets}
        attachedAssetIds={multi ? attachedAssetIds : undefined}
        currentAssetId={multi ? null : value}
        title={dialogTitle}
        description={dialogDescription}
        busy={lockedByUpload}
        uploadDisabled={disabled}
        uploadStatus={uploadStatus}
        uploadNotice={renderedUploadError ? (
          <div className="c-entries-picker__error" role="alert">
            <p className="c-entries-picker__error-text">{renderedUploadError}</p>
            {uploadErrorDetails ? <FailureDetails {...uploadErrorDetails} compact /> : null}
          </div>
        ) : null}
        onUpload={onQuickUpload ? (files, folder) => void uploadFiles(pickImageFiles(files), folder) : undefined}
        onConfirm={confirm}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (triggerRef.current?.isConnected) triggerRef.current.focus({ preventScroll: true });
        }}
      />
    </div>
  );
}
