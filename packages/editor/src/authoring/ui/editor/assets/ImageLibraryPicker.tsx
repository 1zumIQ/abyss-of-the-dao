'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { ImagePlus, Search } from 'lucide-react';
import { useMemo, useRef, useState, type ChangeEvent, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';

import { Button } from '@daoyuan/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@daoyuan/ui/dialog';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@daoyuan/ui/tooltip';
import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';
import { resolveRovingFocusIndex } from '@daoyuan/workshop-client/shell/roving-focus';

import { draftAssetPreviewPath } from '../../api/asset-preview';
import { WORKSHOP_IMAGE_ACCEPT } from './asset-files';
import { ImageFolderGroups, shownGroupImages } from './ImageFolderGroups';
import {
  folderDisplayPath,
  groupImages,
  imageGroupKey,
  imagePickerFolders,
  imageTheme,
  inImageScope,
  matchesImageQuery,
  sortImages,
} from './image-library';
import { messages } from './messages';
import { useFolderFold } from './use-folder-fold';

type Asset = WorkshopAuthoringAssetDescriptorV1;
type PickerFilter = 'all' | 'unused' | 'new';

const GROUP_PAGE = 8;
const PER_GROUP = 12;

export interface ImageLibraryPickerProps {
  assets: readonly Asset[];
  /** Images the target already has: shown as Added and not selectable when adding. */
  attachedAssetIds?: ReadonlySet<string>;
  /** While true (an upload runs), the dialog can't close and nothing can be picked. */
  busy?: boolean;
  /** The image being replaced: selected at open, and choosing it again changes nothing. */
  currentAssetId?: string | null;
  description: string;
  /** `add` picks any number, in click order; `replace` picks one. */
  mode: 'add' | 'replace';
  onConfirm: (assetIds: readonly string[]) => void;
  onOpenChange: (open: boolean) => void;
  /** Where focus goes when the dialog closes; by default it returns to what opened it. */
  onCloseAutoFocus?: (event: Event) => void;
  /** Uploads go here; without it the drop zone is hidden. */
  onUpload?: (files: readonly File[], folder: string) => void;
  open: boolean;
  /** Shown under the drop zone, e.g. an upload failure with its details. */
  uploadNotice?: ReactNode;
  /** Replaces the drop zone's hint while an upload runs. */
  uploadStatus?: ReactNode;
  title: string;
  uploadDisabled?: boolean;
  /** How many entries use each image. Without it the Not used filter is hidden. */
  usage?: ReadonlyMap<string, number>;
}

/** Add images: upload, or pick from a library of hundreds, in folder groups that fold. */
export function ImageLibraryPicker(props: ImageLibraryPickerProps) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => {
      if (open || !props.busy) props.onOpenChange(open);
    }}>
      {props.open ? <ImageLibraryPickerContent {...props} /> : null}
    </Dialog>
  );
}

function ImageLibraryPickerContent({
  assets,
  attachedAssetIds,
  busy = false,
  currentAssetId = null,
  description,
  mode,
  onCloseAutoFocus,
  onConfirm,
  onOpenChange,
  onUpload,
  title,
  uploadDisabled = false,
  uploadNotice,
  uploadStatus,
  usage,
}: ImageLibraryPickerProps) {
  const translateCopy = useTranslations(messages);
  const multi = mode === 'add';
  const attachedPaths = useMemo(() => new Set(
    assets.filter((asset) => attachedAssetIds?.has(asset.assetId)).map((asset) => asset.path),
  ), [assets, attachedAssetIds]);
  const entryFolders = useMemo(() => {
    const folders = new Set<string>();
    for (const path of attachedPaths) {
      const parts = path.split('/').slice(0, -1);
      for (let index = 1; index <= parts.length; index += 1) folders.add(parts.slice(0, index).join('/'));
    }
    return folders;
  }, [attachedPaths]);
  const folders = useMemo(() => imagePickerFolders(assets), [assets]);
  const [folder, setFolder] = useState(() => {
    // Start in the folder of the image being replaced, or of the target's last image in library order, so its siblings come first.
    const last = assets.find((asset) => asset.assetId === currentAssetId)?.path ?? [...attachedPaths].at(-1);
    const group = last === undefined ? undefined : imageGroupKey(last);
    return group && folders.some((option) => option.value === group) ? group : 'all';
  });
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<PickerFilter>('all');
  const [selected, setSelected] = useState<readonly string[]>(() => (!multi && currentAssetId ? [currentAssetId] : []));
  const [groupLimit, setGroupLimit] = useState(GROUP_PAGE);
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => new Set());
  const [dropActive, setDropActive] = useState(false);
  const uploadRef = useRef<HTMLInputElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef(new Map<string, HTMLButtonElement>());
  const typeaheadRef = useRef({ query: '', timestamp: 0 });

  const list = useMemo(() => sortImages(assets.filter((asset) => (
    inImageScope(asset, folder)
    && (filter === 'all' || (filter === 'new' ? inImageScope(asset, 'new') : (usage?.get(asset.assetId) ?? 0) === 0))
    && matchesImageQuery(asset, query)
  )), 'path'), [assets, filter, folder, query, usage]);
  const groups = useMemo(() => groupImages(list), [list]);
  const shownGroups = groups.slice(0, groupLimit);
  const fold = useFolderFold(shownGroups.map((group) => group.key));
  const uploadFolder = folder === 'all' ? 'assets' : folder;
  const count = selected.length;
  // The tiles in view, in order: arrow keys and typeahead move between the selectable ones.
  const focusable = shownGroups.flatMap((group) => (
    shownGroupImages(group, fold.group(group.key).collapsed, openGroups.has(group.key), PER_GROUP)
  )).filter((asset) => !(multi && attachedAssetIds?.has(asset.assetId)));
  const tabStop = focusable.find((asset) => selected.includes(asset.assetId))?.assetId ?? focusable[0]?.assetId ?? null;

  function focusOption(assetId: string | undefined) {
    if (assetId) optionRefs.current.get(assetId)?.focus({ preventScroll: false });
  }

  function handleOptionKeyDown(event: KeyboardEvent<HTMLButtonElement>, assetId: string) {
    const index = focusable.findIndex((asset) => asset.assetId === assetId);
    const next = resolveRovingFocusIndex(event.key, index, focusable.length, 'both');
    if (next !== null) {
      event.preventDefault();
      focusOption(focusable[next]?.assetId);
      return;
    }
    if (event.key.length !== 1 || event.key === ' ' || event.altKey || event.ctrlKey || event.metaKey) return;
    const now = Date.now();
    const previous = typeaheadRef.current;
    const typed = `${now - previous.timestamp <= 700 ? previous.query : ''}${event.key}`.normalize('NFC').toLocaleLowerCase();
    typeaheadRef.current = { query: typed, timestamp: now };
    const match = Array.from(
      { length: focusable.length },
      (_, offset) => focusable[(index + offset + 1) % focusable.length],
    ).find((asset) => asset?.label.normalize('NFC').toLocaleLowerCase().startsWith(typed));
    if (!match) return;
    event.preventDefault();
    focusOption(match.assetId);
  }

  function toggle(asset: Asset) {
    if (busy || (multi && attachedAssetIds?.has(asset.assetId))) return;
    if (!multi) {
      setSelected([asset.assetId]);
      return;
    }
    setSelected((current) => current.includes(asset.assetId)
      ? current.filter((id) => id !== asset.assetId)
      : [...current, asset.assetId]);
  }

  function upload(files: readonly File[]) {
    if (onUpload && !uploadDisabled && !busy && files.length > 0) onUpload(files, uploadFolder);
  }

  function chooseUploads(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    upload(files);
  }

  function handleDrop(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    setDropActive(false);
    upload(Array.from(event.dataTransfer.files));
  }

  const filters: Array<[PickerFilter, string]> = [
    ['all', translateCopy('imagepicker.all')],
    ...(usage ? [['unused', translateCopy('imagepicker.notUsed')] as [PickerFilter, string]] : []),
    ['new', translateCopy('imagepicker.newInDraft')],
  ];
  const resetPaging = () => setGroupLimit(GROUP_PAGE);
  const folderLabel = (value: string, total: number) => (
    `${folderDisplayPath(value)} · ${total}${entryFolders.has(value) ? ` · ${translateCopy('imagepicker.thisEntry')}` : ''}`
  );

  return (
    <DialogContent
      className="c-picker"
      showCloseButton={!busy}
      onEscapeKeyDown={(event) => {
        if (busy) event.preventDefault();
      }}
      onPointerDownOutside={(event) => {
        if (busy) event.preventDefault();
      }}
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        searchRef.current?.focus({ preventScroll: true });
      }}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <TooltipProvider delayDuration={400}>
        <div className="c-picker__head">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </div>
        {onUpload ? (
          <button
            type="button"
            className={`c-dropzone c-picker__drop${dropActive ? ' is-active' : ''}`}
            disabled={uploadDisabled || busy}
            onClick={() => uploadRef.current?.click()}
            onDragEnter={(event) => {
              event.preventDefault();
              setDropActive(true);
            }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={() => setDropActive(false)}
            onDrop={handleDrop}
          >
            <span className="c-dropzone__icon" aria-hidden="true"><ImagePlus /></span>
            <b>{translateCopy(multi ? 'imagepicker.dropImages' : 'imagepicker.dropImage')}</b>
            <small role={uploadStatus ? 'status' : undefined}>
              {uploadStatus ?? translateCopy(multi ? 'imagepicker.uploadHintMany' : 'imagepicker.uploadHintOne', { folder: `${uploadFolder}/` })}
            </small>
            <input
              ref={uploadRef}
              hidden
              type="file"
              accept={WORKSHOP_IMAGE_ACCEPT}
              multiple={multi}
              tabIndex={-1}
              aria-hidden="true"
              onChange={chooseUploads}
            />
          </button>
        ) : null}
        {uploadNotice}
        <div className="c-picker__bar">
          <label className="c-search">
            <Search />
            <input
              ref={searchRef}
              type="search"
              placeholder={translateCopy('imagelibrary.searchImages', { count: assets.length })}
              aria-label={translateCopy('imagepicker.searchLabel')}
              value={query}
              onChange={(event) => {
                setQuery(event.currentTarget.value);
                resetPaging();
              }}
            />
          </label>
          <NativeSelect
            className="c-picker__folder"
            aria-label={translateCopy('imagepicker.folder')}
            title={folder === 'all' ? translateCopy('imagepicker.allFolders') : folder}
            value={folder}
            onChange={(event) => {
              setFolder(event.currentTarget.value);
              resetPaging();
            }}
          >
            <NativeSelectOption value="all">{`${translateCopy('imagepicker.allFolders')} · ${assets.length}`}</NativeSelectOption>
            {folders.map((option) => (
              <NativeSelectOption key={option.value} value={option.value}>
                {`${option.nested ? '\u00a0\u00a0' : ''}${folderLabel(option.value, option.count)}`}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <div className="c-segmented" role="group" aria-label={translateCopy('imagepicker.show')}>
            {filters.map(([value, label]) => (
              <button
                key={value}
                type="button"
                className="c-segmented__item"
                aria-pressed={filter === value}
                onClick={() => {
                  setFilter(value);
                  resetPaging();
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="c-picker__count" aria-live="polite">
            {list.length === assets.length
              ? translateCopy('imagelibrary.images', { count: assets.length })
              : `${list.length} / ${assets.length}`}
          </span>
        </div>
        <div
          className="c-picker__body"
          role="listbox"
          aria-multiselectable={multi}
          aria-label={translateCopy('imagepicker.library')}
        >
          {list.length === 0 ? (
            <p className="c-list-empty">{translateCopy('imagepicker.noImagesMatch')}</p>
          ) : (
            <>
              <ImageFolderGroups
                fold={fold}
                groups={shownGroups}
                perGroup={PER_GROUP}
                openGroups={openGroups}
                onToggleOpen={(key) => setOpenGroups((current) => {
                  const next = new Set(current);
                  if (next.has(key)) next.delete(key);
                  else next.add(key);
                  return next;
                })}
                renderTile={(asset) => {
                  const added = multi && (attachedAssetIds?.has(asset.assetId) ?? false);
                  const isSelected = selected.includes(asset.assetId);
                  const used = usage?.get(asset.assetId);
                  const meta = added
                    ? translateCopy('imagepicker.alreadyInThisEntry')
                    : used === undefined
                      ? `${asset.width} × ${asset.height}`
                      : used === 0
                        ? translateCopy('imagepicker.notUsed')
                        : used === 1
                          ? translateCopy('imagepicker.usedByOne')
                          : translateCopy('imagepicker.usedBy', { count: used });
                  const tileTheme = imageTheme(asset.path);
                  return (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          role="option"
                          className={`c-picker__option${isSelected ? ' is-selected' : ''}${added ? ' is-added' : ''}`}
                          aria-selected={isSelected}
                          aria-disabled={added || undefined}
                          disabled={busy}
                          aria-label={asset.label}
                          tabIndex={asset.assetId === tabStop ? 0 : -1}
                          ref={(node) => {
                            if (node) optionRefs.current.set(asset.assetId, node);
                            else optionRefs.current.delete(asset.assetId);
                          }}
                          onKeyDown={(event) => handleOptionKeyDown(event, asset.assetId)}
                          onClick={() => toggle(asset)}
                        >
                          <span className="c-picker__thumb">
                            <img
                              src={draftAssetPreviewPath(asset.previewTarget)}
                              alt=""
                              width={asset.width}
                              height={asset.height}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                            />
                            {tileTheme ? <span className="c-theme-tag">{tileTheme}</span> : null}
                            {multi ? (
                              <span className={`c-picker__check${isSelected ? ' is-on' : ''}`} aria-hidden="true">
                                {isSelected ? selected.indexOf(asset.assetId) + 1 : ''}
                              </span>
                            ) : null}
                            {added ? <span className="c-picker__added">{translateCopy('imagepicker.added')}</span> : null}
                          </span>
                          <span className="c-picker__name">{asset.label}</span>
                          <span className="c-picker__meta">{meta}</span>
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom" sideOffset={4}>
                        <span className="c-picker__tip">
                          <b>{asset.label}</b>
                          <code>{asset.path}</code>
                          {tileTheme ? <span>{translateCopy('imagepicker.theme', { theme: tileTheme })}</span> : null}
                          <span>{meta}</span>
                        </span>
                      </TooltipContent>
                    </Tooltip>
                  );
                }}
              />
              {groups.length > groupLimit ? (
                <div className="c-picker__more">
                  <Button type="button" variant="outline" size="sm" onClick={() => setGroupLimit((limit) => limit + GROUP_PAGE)}>
                    {translateCopy('imagegroups.showMoreGroups', {
                      count: Math.min(GROUP_PAGE, groups.length - groupLimit),
                      hidden: groups.length - groupLimit,
                    })}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </div>
        <div className="c-picker__foot">
          <span className="c-picker__selection">
            {multi
              ? count === 0
                ? translateCopy('imagepicker.selectImagesToAdd')
                : count === 1
                  ? translateCopy('imagepicker.oneImageSelected')
                  : translateCopy('imagepicker.imagesSelected', { count })
              : count === 0
                ? translateCopy('imagepicker.selectAnImage')
                : translateCopy('imagepicker.oneImageSelected')}
            {count > 0 ? (
              <button type="button" className="c-picker__link" onClick={() => setSelected([])}>
                {translateCopy('imagepicker.clear')}
              </button>
            ) : null}
          </span>
          <Button type="button" variant="ghost" disabled={busy} onClick={() => onOpenChange(false)}>{translateCopy('imagepicker.cancel')}</Button>
          <Button
            type="button"
            disabled={count === 0 || busy || (!multi && selected[0] === currentAssetId)}
            onClick={() => onConfirm(selected)}
          >
            {multi
              ? count > 1 ? translateCopy('imagepicker.addImages', { count }) : translateCopy('imagepicker.addImage')
              : translateCopy('imagepicker.useThisImage')}
          </Button>
        </div>
      </TooltipProvider>
    </DialogContent>
  );
}
