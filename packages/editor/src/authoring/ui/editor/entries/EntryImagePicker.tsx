'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { ChevronDown, ImageOff, ImagePlus, Plus, Search } from 'lucide-react';
import {
  type AnimationEvent,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';

import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';
import { Button } from '@daoyuan/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@daoyuan/ui/dialog';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { resolveRovingFocusIndex } from '@daoyuan/workshop-client/shell/roving-focus';

import { draftAssetPreviewPath } from '../../api/asset-preview';
import { imageUploadFailureStep } from '../../api/image-upload-step';
import { presentAuthoringFailureNotice, workshopAuthoringFailureDetails, type AuthoringFailureNotice } from '../../failures';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { formatBytes, pickImageFile, WORKSHOP_IMAGE_ACCEPT } from '../assets/asset-files';
import { Segmented, Tip, TipText } from './kinds/field-ui';

/**
 * Trigger variants: media fills the selected image or shows an empty dashed
 * frame; add-tile is the trailing thumbnail tile; add-block fills the empty
 * state. Add variants pick several images in the dialog, the media variant one.
 * onQuickUpload also enables direct drag-and-drop upload on the trigger.
 */
type FailureMessage = AuthoringFailureNotice<keyof typeof messages.en>;

type EntryImagePickerVariant = 'media' | 'add-tile' | 'add-block';
type Asset = WorkshopAuthoringAssetDescriptorV1;
type LibraryFilter = 'all' | 'new';

/** Groups show this many images until expanded; the list shows this many groups per page. */
const PER_GROUP = 12;
const GROUP_PAGE = 8;

export interface EntryImagePickerProps<Slot = never> {
  ariaLabel: string;
  assets: readonly Asset[];
  /** Add variants: images already in the entry, shown as added. */
  attachedAssetIds?: readonly string[];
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
  onQuickUpload?: (
    file: File,
    onProgress: (percentage: number) => void,
  ) => Promise<string>;
  /** What this picker currently edits; a direct drop reports it back with its late result. */
  slot?: Slot;
  /** Tooltip of the trigger. */
  tooltip?: ReactNode;
  value: string | null;
  /** A replaced entry's image that is still the original's published file, not a Draft asset. */
  publishedUrl?: string | undefined;
  variant?: EntryImagePickerVariant;
}

function folderOf(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? '' : path.slice(0, slash);
}

/** Images group by entry folder: every theme subfolder of a character sits in its character's group. */
function groupKeyOf(folder: string): string {
  return /^assets\/characters\/[^/]+/u.exec(folder)?.[0] ?? folder;
}

function themeOf(folder: string): string {
  const theme = /^assets\/characters\/[^/]+\/(.+)$/u.exec(folder)?.[1];
  return theme && theme !== 'default' ? theme : '';
}

function topFolderOf(folder: string): string {
  return folder.split('/').slice(0, 3).join('/');
}

function inFolder(asset: Asset, folder: string): boolean {
  if (folder === 'all') return true;
  const own = folderOf(asset.path);
  return own === folder || own.startsWith(`${folder}/`);
}

/** Every file of a list that may be a supported image. */
function pickImageFiles(files: ArrayLike<File> | null | undefined): File[] {
  if (!files) return [];
  return Array.from(files).filter((file) => pickImageFile([file]) === file);
}

export function EntryImagePicker<Slot = never>({
  ariaLabel,
  assets,
  attachedAssetIds = [],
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
  const [libraryDropActive, setLibraryDropActive] = useState(false);
  const [dropActive, setDropActive] = useState(false);
  const [dropPending, setDropPending] = useState(false);
  const [dropProgress, setDropProgress] = useState<number | null>(null);
  const [dropError, setDropError] = useState<FailureMessage | null>(null);
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [query, setQuery] = useState('');
  const [folder, setFolder] = useState('all');
  const [filter, setFilter] = useState<LibraryFilter>('all');
  const [groupLimit, setGroupLimit] = useState(GROUP_PAGE);
  const [expanded, setExpanded] = useState<readonly string[]>([]);
  const [folded, setFolded] = useState<readonly string[]>([]);
  const [foldMotion, setFoldMotion] = useState<Readonly<{ keys: readonly string[]; kind: 'in' | 'out' }> | null>(null);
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
  const fileInputRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef(new Map<string, HTMLButtonElement>());
  const typeaheadRef = useRef({ query: '', timestamp: 0 });
  const dropDepth = useRef(0);
  const libraryDropDepth = useRef(0);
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
  const attached = new Set(multi ? attachedAssetIds : []);
  const lockedByUpload = uploading !== null;

  // Library view.
  const needle = query.trim().toLocaleLowerCase();
  const visible = assets.filter((asset) => inFolder(asset, folder)
    && (filter === 'all' || asset.source === 'draft_private')
    && (!needle
      || asset.label.toLocaleLowerCase().includes(needle)
      || asset.path.toLocaleLowerCase().includes(needle)));
  const groups = new Map<string, Asset[]>();
  for (const asset of visible) {
    const key = groupKeyOf(folderOf(asset.path));
    const list = groups.get(key);
    if (list) list.push(asset);
    else groups.set(key, [asset]);
  }
  const groupKeys = [...groups.keys()];
  const shownGroups = groupKeys.slice(0, groupLimit);
  const shownOptions = shownGroups.flatMap((key) => {
    if (folded.includes(key)) return [];
    const list = groups.get(key) ?? [];
    return expanded.includes(key) ? list : list.slice(0, PER_GROUP);
  });
  const focusableOptions = shownOptions.filter((asset) => !attached.has(asset.assetId));
  const tabStop = focusableOptions.find((asset) => selected.includes(asset.assetId))?.assetId
    ?? focusableOptions[0]?.assetId
    ?? null;

  const folderLabel = (key: string) => key.replace(/^assets\/?/u, '') || t('fields.pickerTopLevel');
  const allFolders = [...new Set(assets.map((asset) => folderOf(asset.path)))];
  const topFolders = [...new Set(allFolders.map(topFolderOf))];
  const subFolders = allFolders.filter((candidate) => !topFolders.includes(candidate));
  const entryFolders = new Set(assets
    .filter((asset) => attachedAssetIds.includes(asset.assetId))
    .map((asset) => folderOf(asset.path)));
  const folderOption = (key: string, nested: boolean) => {
    const count = assets.filter((asset) => (nested ? folderOf(asset.path) === key : inFolder(asset, key))).length;
    const text = entryFolders.has(key)
      ? t('fields.pickerFolderOptionEntry', { value1: folderLabel(key), value2: String(count) })
      : t('fields.pickerFolderOption', { value1: folderLabel(key), value2: String(count) });
    return nested ? `\u00a0\u00a0${text}` : text;
  };

  const resetLibrary = () => {
    setQuery('');
    setFilter('all');
    setGroupLimit(GROUP_PAGE);
    setExpanded([]);
    setUploadError(null);
    // Open on the folder of the image being changed, or of the entry's last image.
    const anchor = multi
      ? [...attachedAssetIds].reverse()
        .map((assetId) => assets.find((asset) => asset.assetId === assetId))
        .find((asset) => asset !== undefined)
      : current;
    setFolder(anchor ? topFolderOf(folderOf(anchor.path)) : 'all');
    setSelected(!multi && value ? [value] : []);
  };

  const openDialog = () => {
    if (dropPending) return;
    resetLibrary();
    setOpen(true);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && uploadPendingRef.current) return;
    setOpen(nextOpen);
  };

  const toggleOption = (assetId: string) => {
    if (uploadPendingRef.current || attached.has(assetId)) return;
    if (!multi) {
      setSelected([assetId]);
      return;
    }
    setSelected((previous) => (previous.includes(assetId)
      ? previous.filter((candidate) => candidate !== assetId)
      : [...previous, assetId]));
  };

  const confirm = () => {
    if (uploadPendingRef.current || selected.length === 0) return;
    if (multi) {
      if (onAdd) onAdd(selected);
      else onChange(selected[0] ?? null);
    } else {
      onChange(selected[0] ?? null);
    }
    setOpen(false);
  };

  function uploadFiles(files: readonly File[]) {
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
          }));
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

  function chooseFiles(event: ChangeEvent<HTMLInputElement>) {
    const files = pickImageFiles(event.currentTarget.files);
    event.currentTarget.value = '';
    void uploadFiles(files);
  }

  function handleLibraryDrop(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    libraryDropDepth.current = 0;
    setLibraryDropActive(false);
    void uploadFiles(pickImageFiles(event.dataTransfer.files));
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

  function focusOption(assetId: string | undefined): void {
    if (assetId) optionRefs.current.get(assetId)?.focus({ preventScroll: false });
  }

  function handleOptionKeyDown(event: KeyboardEvent<HTMLButtonElement>, assetId: string): void {
    const currentIndex = focusableOptions.findIndex((asset) => asset.assetId === assetId);
    const nextIndex = resolveRovingFocusIndex(event.key, currentIndex, focusableOptions.length, 'both');
    if (nextIndex !== null) {
      event.preventDefault();
      focusOption(focusableOptions[nextIndex]?.assetId);
      return;
    }
    if (event.key.length !== 1 || event.key === ' ' || event.altKey || event.ctrlKey || event.metaKey) return;
    const now = Date.now();
    const previous = typeaheadRef.current;
    const typed = `${now - previous.timestamp <= 700 ? previous.query : ''}${event.key}`
      .normalize('NFC')
      .toLocaleLowerCase();
    typeaheadRef.current = { query: typed, timestamp: now };
    const match = Array.from(
      { length: focusableOptions.length },
      (_, offset) => focusableOptions[(currentIndex + offset + 1) % focusableOptions.length],
    ).find((asset) => asset?.label.normalize('NFC').toLocaleLowerCase().startsWith(typed));
    if (!match) return;
    event.preventDefault();
    focusOption(match.assetId);
  }

  // Without matchMedia (no layout engine) there is no motion to wait for either.
  const reduceMotion = () => typeof window.matchMedia !== 'function'
    || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Folding plays the tiles out before removing them; unfolding inserts them and plays them in. The tiles'
  // animations end the motion, so reduced motion, which has none, folds at once.
  const foldKeys = (keys: readonly string[], close: boolean) => setFolded((previous) => (close
    ? [...new Set([...previous, ...keys])]
    : previous.filter((key) => !keys.includes(key))));
  const setFold = (keys: readonly string[], close: boolean) => {
    if (foldMotion?.kind === 'out') foldKeys(foldMotion.keys, true);
    if (close && !reduceMotion()) {
      setFoldMotion({ keys, kind: 'out' });
      return;
    }
    foldKeys(keys, close);
    setFoldMotion(close ? null : { keys, kind: 'in' });
  };
  const finishFoldMotion = (event: AnimationEvent<HTMLElement>) => {
    if (event.animationName === 'v2-tile-out' && foldMotion?.kind === 'out') {
      foldKeys(foldMotion.keys, true);
      setFoldMotion(null);
    }
  };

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

  const count = selected.length;
  const selectionLabel = multi
    ? count === 0
      ? t('fields.pickerSelectToAdd')
      : count === 1 ? t('fields.pickerSelectedOne') : t('fields.pickerSelectedMany', { value1: String(count) })
    : count === 0 ? t('fields.pickerSelectOne') : t('fields.pickerSelectedOne');
  const confirmLabel = multi
    ? count > 1 ? t('fields.pickerAddMany', { value1: String(count) }) : t('fields.pickerAddOne')
    : t('fields.pickerUseImage');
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
      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent
          className="v2-picker"
          showCloseButton={!lockedByUpload}
          onEscapeKeyDown={(event) => {
            if (uploadPendingRef.current) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (uploadPendingRef.current) event.preventDefault();
          }}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            searchRef.current?.focus({ preventScroll: true });
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (triggerRef.current?.isConnected) {
              triggerRef.current.focus({ preventScroll: true });
            }
          }}
        >
          <div className="v2-picker__head">
            <DialogTitle>{dialogTitle}</DialogTitle>
            <DialogDescription>{dialogDescription}</DialogDescription>
          </div>
          {onQuickUpload ? (
            <>
              <button
                type="button"
                className={`c-dropzone v2-picker__drop${libraryDropActive ? ' is-active' : ''}`}
                disabled={disabled || lockedByUpload}
                onClick={() => fileInputRef.current?.click()}
                onDragEnter={(event) => {
                  event.preventDefault();
                  libraryDropDepth.current += 1;
                  setLibraryDropActive(true);
                }}
                onDragOver={(event) => event.preventDefault()}
                onDragLeave={() => {
                  libraryDropDepth.current = Math.max(0, libraryDropDepth.current - 1);
                  if (libraryDropDepth.current === 0) setLibraryDropActive(false);
                }}
                onDrop={handleLibraryDrop}
              >
                <span className="c-dropzone__icon" aria-hidden="true"><ImagePlus /></span>
                <b>{multi ? t('fields.pickerDrop') : t('fields.pickerDropOne')}</b>
                <small role={uploadStatus ? 'status' : undefined}>
                  {uploadStatus ?? (multi ? t('fields.pickerUploadHint') : t('fields.pickerUploadHintOne'))}
                </small>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept={WORKSHOP_IMAGE_ACCEPT}
                multiple={multi}
                hidden
                tabIndex={-1}
                onChange={chooseFiles}
              />
            </>
          ) : null}
          {renderedUploadError ? (
            <div className="c-entries-picker__error" role="alert">
              <p className="c-entries-picker__error-text">{renderedUploadError}</p>
              {uploadErrorDetails ? <FailureDetails {...uploadErrorDetails} compact /> : null}
            </div>
          ) : null}
          <div className="v2-picker__bar">
            <label className="v2-search">
              <Search aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                placeholder={t('fields.pickerSearchPlaceholder', { value1: String(assets.length) })}
                aria-label={t('fields.pickerSearchLabel')}
                value={query}
                onChange={(event) => {
                  setQuery(event.currentTarget.value);
                  setGroupLimit(GROUP_PAGE);
                }}
              />
            </label>
            <NativeSelect
              className="v2-picker__folder"
              aria-label={t('fields.pickerFolder')}
              title={folder === 'all' ? t('fields.pickerAllFolders', { value1: String(assets.length) }) : folder}
              value={folder}
              onChange={(event) => {
                setFolder(event.currentTarget.value);
                setGroupLimit(GROUP_PAGE);
              }}
            >
              <NativeSelectOption value="all">{t('fields.pickerAllFolders', { value1: String(assets.length) })}</NativeSelectOption>
              {topFolders.map((key) => (
                <NativeSelectOption key={key} value={key}>{folderOption(key, false)}</NativeSelectOption>
              ))}
              {subFolders.slice(0, 12).map((key) => (
                <NativeSelectOption key={key} value={key}>{folderOption(key, true)}</NativeSelectOption>
              ))}
            </NativeSelect>
            <Segmented
              label={t('fields.pickerShow')}
              value={filter}
              options={[['all', t('fields.pickerFilterAll')], ['new', t('fields.pickerFilterNew')]]}
              onChange={(next) => {
                setFilter(next);
                setGroupLimit(GROUP_PAGE);
              }}
            />
            <span className="v2-picker__count" aria-live="polite">
              {visible.length === assets.length
                ? t('fields.pickerCountAll', { value1: String(assets.length) })
                : t('fields.pickerCountSome', { value1: String(visible.length), value2: String(assets.length) })}
            </span>
          </div>
          <div
            className="v2-picker__body"
            role="listbox"
            aria-multiselectable={multi}
            aria-label={t('fields.pickerLibrary')}
          >
            {visible.length === 0 ? (
              <p className="v2-list-empty">{t('fields.pickerEmpty')}</p>
            ) : (
              <div className="v2-groups">
                {shownGroups.map((key) => {
                  const list = groups.get(key) ?? [];
                  const isFolded = folded.includes(key);
                  const isOpen = expanded.includes(key);
                  const moving = foldMotion?.keys.includes(key) ? foldMotion.kind : null;
                  const items = isFolded ? [] : isOpen ? list : list.slice(0, PER_GROUP);
                  const label = folderLabel(key);
                  const toggle = (event: MouseEvent<HTMLButtonElement>) => {
                    setFold(event.altKey ? shownGroups : [key], !isFolded);
                  };
                  return (
                    <section
                      key={key}
                      onAnimationEnd={finishFoldMotion}
                      className={`v2-group${isFolded ? ' is-collapsed' : ''}${moving === 'in' ? ' is-entering' : moving === 'out' ? ' is-leaving' : ''}`}
                      aria-label={label}
                    >
                      <h5 className="v2-group__head">
                        <Tip
                          content={(
                            <TipText title={label}>
                              <code>{key || 'assets'}</code>
                              <span>{isFolded ? t('fields.pickerFoldHintClosed') : t('fields.pickerFoldHintOpen')}</span>
                            </TipText>
                          )}
                        >
                          <button
                            type="button"
                            className="v2-group__toggle"
                            aria-expanded={!isFolded}
                            aria-label={isFolded
                              ? t('fields.pickerExpand', { value1: label })
                              : t('fields.pickerCollapse', { value1: label })}
                            onClick={toggle}
                            onKeyDown={(event) => {
                              if (event.key === 'ArrowLeft' && !isFolded) {
                                event.preventDefault();
                                setFold([key], true);
                              }
                              if (event.key === 'ArrowRight' && isFolded) {
                                event.preventDefault();
                                setFold([key], false);
                              }
                            }}
                          >
                            <span className="v2-group__chev" aria-hidden="true"><ChevronDown /></span>
                            <span className="v2-group__name">{label}</span>
                            <small>{list.length}</small>
                          </button>
                        </Tip>
                      </h5>
                      <div className="v2-group__tiles">
                        {items.map((asset) => {
                          const added = attached.has(asset.assetId);
                          const isSelected = selected.includes(asset.assetId);
                          const theme = themeOf(folderOf(asset.path));
                          const meta = added
                            ? t('fields.pickerAlreadyAdded')
                            : `${asset.width} × ${asset.height} · ${formatBytes(asset.byteLength)}`;
                          return (
                            <div key={asset.assetId} className="v2-group__cell">
                              <Tip
                                side="bottom"
                                content={(
                                  <TipText title={asset.label}>
                                    <code>{asset.path}</code>
                                    {theme ? <span>{t('fields.pickerThemeTip', { value1: theme })}</span> : null}
                                    <span>{meta}</span>
                                  </TipText>
                                )}
                              >
                                <button
                                  type="button"
                                  role="option"
                                  aria-selected={isSelected}
                                  aria-disabled={added || undefined}
                                  className={`v2-picker__option${isSelected ? ' is-selected' : ''}${added ? ' is-added' : ''}`}
                                  disabled={disabled || lockedByUpload}
                                  tabIndex={asset.assetId === tabStop ? 0 : -1}
                                  ref={(node) => {
                                    if (node) optionRefs.current.set(asset.assetId, node);
                                    else optionRefs.current.delete(asset.assetId);
                                  }}
                                  onClick={() => toggleOption(asset.assetId)}
                                  onDoubleClick={() => {
                                    if (!multi) confirm();
                                  }}
                                  onKeyDown={(event) => {
                                    if (event.key === 'Enter' && !multi && isSelected) {
                                      event.preventDefault();
                                      confirm();
                                      return;
                                    }
                                    handleOptionKeyDown(event, asset.assetId);
                                  }}
                                >
                                  <span className="v2-picker__thumb">
                                    {/* authenticated preview URLs cannot pass through next/image. */}
                                    <img src={draftAssetPreviewPath(asset.previewTarget)} alt="" loading="lazy" />
                                    {theme ? <span className="v2-theme-tag">{theme}</span> : null}
                                    {multi ? (
                                      <span className={`v2-picker__check${isSelected ? ' is-on' : ''}`} aria-hidden="true">
                                        {isSelected ? selected.indexOf(asset.assetId) + 1 : ''}
                                      </span>
                                    ) : null}
                                    {added ? <span className="v2-picker__added">{t('fields.pickerAdded')}</span> : null}
                                  </span>
                                  <span className="v2-picker__name">{asset.label}</span>
                                  <span className="v2-picker__meta">{meta}</span>
                                </button>
                              </Tip>
                            </div>
                          );
                        })}
                        {!isFolded && list.length > PER_GROUP ? (
                          <button
                            type="button"
                            className="v2-group__more"
                            aria-label={isOpen
                              ? t('fields.pickerShowFewer')
                              : t('fields.pickerShowAll', { value1: String(list.length) })}
                            onClick={() => setExpanded((previous) => (isOpen
                              ? previous.filter((candidate) => candidate !== key)
                              : [...previous, key]))}
                          >
                            {isOpen ? t('fields.pickerLess') : t('fields.pickerMore', { value1: String(list.length - PER_GROUP) })}
                          </button>
                        ) : null}
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
            {groupKeys.length > groupLimit ? (
              <div className="v2-picker__more">
                <Button type="button" variant="outline" size="sm" onClick={() => setGroupLimit(groupLimit + GROUP_PAGE)}>
                  {t('fields.pickerMoreGroups', {
                    value1: String(Math.min(GROUP_PAGE, groupKeys.length - groupLimit)),
                    value2: String(groupKeys.length - groupLimit),
                  })}
                </Button>
              </div>
            ) : null}
          </div>
          <div className="v2-picker__foot">
            <span className="v2-picker__selection">
              {selectionLabel}
              {multi && count > 0 ? (
                <button type="button" className="v2-picker__link" onClick={() => setSelected([])}>
                  {t('fields.pickerClear')}
                </button>
              ) : null}
            </span>
            <Button type="button" variant="ghost" disabled={lockedByUpload} onClick={() => setOpen(false)}>
              {t('fields.pickerCancel')}
            </Button>
            <Button
              type="button"
              disabled={count === 0 || lockedByUpload || (!multi && selected[0] === value)}
              onClick={confirm}
            >
              {confirmLabel}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
