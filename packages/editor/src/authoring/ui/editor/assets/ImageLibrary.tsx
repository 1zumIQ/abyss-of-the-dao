'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import {
  ArrowDownWideNarrow,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Folder,
  ImagePlus,
  ListChecks,
  ListFilter,
  Search,
  Trash,
  X,
} from 'lucide-react';
import {
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type CSSProperties,
  type DragEvent,
} from 'react';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@daoyuan/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@daoyuan/ui/popover';
import { isTypingTarget, useSearchShortcut } from '@daoyuan/ui/search-shortcut';
import { Tooltip, TooltipContent, TooltipTrigger } from '@daoyuan/ui/tooltip';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import { identicalAssetGroups, type WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';

import { draftAssetPreviewPath } from '../../api/asset-preview';
import type { AuthoringIssue } from '../AuthoringIssues';
import { FieldIssueList } from '../FieldIssueList';
import { WORKSHOP_IMAGE_ACCEPT, formatBytes } from './asset-files';
import { ImageFolderGroups } from './ImageFolderGroups';
import {
  folderDisplayPath,
  groupImages,
  imageFolderTree,
  imageFilterGroupsOn,
  imageFormat,
  imageFormatOptions,
  imageGroupKey,
  imageRailRows,
  imageTheme,
  imageThemeOptions,
  inImageScope,
  matchesImageQuery,
  NO_IMAGE_FILTER,
  passesImageFilter,
  sortImages,
  toggleFilterValue,
  type ImageFilter,
  type ImageLibraryScope,
  type ImageSort,
} from './image-library';
import { messages } from './messages';
import { useFolderFold } from './use-folder-fold';

type Asset = WorkshopAuthoringAssetDescriptorV1;

/** Groups shown before "Show more groups", and images per group before its "+N more" cell. */
const GROUP_PAGE = 8;
const PER_GROUP = 24;
const NO_ISSUES: readonly AuthoringIssue[] = [];

export interface ImageLibraryProps {
  assets: readonly Asset[];
  busy: boolean;
  editable: boolean;
  /** A deep-linked image: it starts current and its group starts shown in full. */
  focusAssetId: string | null;
  issuesById: ReadonlyMap<string, readonly AuthoringIssue[]>;
  onDelete: (assets: readonly Asset[]) => void;
  onRename: (asset: Asset) => void;
  onReplace: (asset: Asset, file: File) => void;
  /** Files to upload into a folder (`assets` or below). */
  onUpload: (files: readonly File[], folder: string) => void;
}

const SHAPES = ['any', 'portrait', 'landscape', 'square'] as const;

/** A nested folder in the phone's folder menu steps in by one rem per level. */
function folderIndent(depth: number): CSSProperties | undefined {
  return depth > 0 ? { paddingInlineStart: `${1.25 + depth}rem` } : undefined;
}

/** The rail views that are not a folder; uploads from them go to `assets`. */
function isViewScope(scope: ImageLibraryScope): scope is 'all' | 'new' | 'top' {
  return scope === 'all' || scope === 'new' || scope === 'top';
}

/** Images and styles · Images: folder rail, toolbar, folder groups and the inspector for the current image. */
export function ImageLibrary({
  assets,
  busy,
  editable,
  focusAssetId,
  issuesById,
  onDelete,
  onRename,
  onReplace,
  onUpload,
}: ImageLibraryProps) {
  const translateCopy = useTranslations(messages);
  const [scope, setScope] = useState<ImageLibraryScope>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<ImageSort>('path');
  const [filter, setFilter] = useState<ImageFilter>(NO_IMAGE_FILTER);
  const [filterOpen, setFilterOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [checked, setChecked] = useState<ReadonlySet<string>>(() => new Set());
  const [currentId, setCurrentId] = useState<string | null>(focusAssetId);
  // The deep-linked image's group starts open and within the shown groups.
  const [focusGroup] = useState(() => {
    const asset = focusAssetId ? assets.find((candidate) => candidate.assetId === focusAssetId) : undefined;
    return asset ? imageGroupKey(asset.path) : null;
  });
  const [openGroups, setOpenGroups] = useState<ReadonlySet<string>>(() => new Set(focusGroup ? [focusGroup] : []));
  const [railExpanded, setRailExpanded] = useState<ReadonlySet<string>>(() => new Set());
  const [dropActive, setDropActive] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

  const tree = useMemo(() => imageFolderTree(assets), [assets]);
  // The scope and the search pick the images; the filter narrows them, and its counts read from the same set.
  const shown = useMemo(() => assets.filter((asset) => (
    inImageScope(asset, scope) && matchesImageQuery(asset, query)
  )), [assets, query, scope]);
  const list = useMemo(() => sortImages(shown.filter((asset) => passesImageFilter(asset, filter)), sort), [filter, shown, sort]);
  const groups = useMemo(() => groupImages(list), [list]);
  const [groupLimit, setGroupLimit] = useState(() => (
    Math.max(GROUP_PAGE, groups.findIndex((group) => group.key === focusGroup) + 1)
  ));
  const shownGroups = groups.slice(0, groupLimit);
  const fold = useFolderFold(shownGroups.map((group) => group.key));
  const current = assets.find((asset) => asset.assetId === currentId) ?? list[0] ?? null;
  const identical = useMemo(() => (
    identicalAssetGroups(assets).find((group) => group.some(({ assetId }) => assetId === current?.assetId))
      ?.filter(({ assetId }) => assetId !== current?.assetId) ?? []
  ), [assets, current?.assetId]);
  const canAct = editable && !busy;
  const uploadFolder = isViewScope(scope) ? 'assets' : scope;

  // "/" moves focus to the search field, as the hint inside it says.
  useSearchShortcut(searchRef);

  function pickScope(next: ImageLibraryScope) {
    setScope(next);
    setGroupLimit(GROUP_PAGE);
    const first = sortImages(assets.filter((asset) => inImageScope(asset, next)), sort)[0];
    if (first) setCurrentId(first.assetId);
  }

  function changeFilter(next: ImageFilter) {
    setFilter(next);
    setGroupLimit(GROUP_PAGE);
  }

  function toggleChecked(ids: readonly string[], on: boolean) {
    setChecked((currentSet) => {
      const next = new Set(currentSet);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  function toggleSelecting() {
    setSelecting((value) => !value);
    setChecked(new Set());
  }

  function chooseUploads(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (files.length > 0) onUpload(files, uploadFolder);
  }

  function chooseReplacement(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file && current) onReplace(current, file);
  }

  function handleDragEnter(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepth.current += 1;
    if (canAct) setDropActive(true);
  }

  function handleDragLeave() {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDropActive(false);
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    dragDepth.current = 0;
    setDropActive(false);
    const files = Array.from(event.dataTransfer.files);
    if (canAct && files.length > 0) onUpload(files, uploadFolder);
  }

  function handlePaste(event: ClipboardEvent<HTMLDivElement>) {
    if (isTypingTarget(event.target)) return;
    const files = Array.from(event.clipboardData.files);
    if (!canAct || files.length === 0) return;
    event.preventDefault();
    onUpload(files, uploadFolder);
  }

  const rows = imageRailRows(tree, scope, railExpanded);
  const viewNodes: Array<Readonly<{ value: ImageLibraryScope; label: string; count: number }>> = [
    { value: 'all', label: translateCopy('imagelibrary.allImages'), count: assets.length },
    { value: 'new', label: translateCopy('imagelibrary.newInThisDraft'), count: assets.filter((asset) => inImageScope(asset, 'new')).length },
    { value: 'top', label: translateCopy('imagelibrary.coverAndReadme'), count: assets.filter((asset) => inImageScope(asset, 'top')).length },
  ];
  const crumb = isViewScope(scope)
    ? viewNodes.find((node) => node.value === scope)?.label ?? ''
    : folderDisplayPath(scope).split('/').join(' / ');
  const countLabel = list.length === 1
    ? translateCopy('imagelibrary.oneImage')
    : translateCopy('imagelibrary.images', { count: list.length });
  const sortLabels: Record<ImageSort, string> = {
    path: translateCopy('imagelibrary.sortPath'),
    name: translateCopy('imagelibrary.sortName'),
    size: translateCopy('imagelibrary.sortSize'),
  };
  const checkedAssets = assets.filter((asset) => checked.has(asset.assetId));
  const allChecked = list.length > 0 && list.every((asset) => checked.has(asset.assetId));
  const filtersOn = imageFilterGroupsOn(filter);
  const filterLabel = filtersOn > 0
    ? translateCopy('imagelibrary.filterImagesOn', { count: filtersOn })
    : translateCopy('imagelibrary.filterImages');
  const formatOptions = imageFormatOptions(assets, shown, filter);
  const themeOptions = imageThemeOptions(assets, shown, filter);
  const shapeLabels: Record<ImageFilter['shape'], string> = {
    any: translateCopy('imagelibrary.shapeAny'),
    portrait: translateCopy('imagelibrary.shapePortrait'),
    landscape: translateCopy('imagelibrary.shapeLandscape'),
    square: translateCopy('imagelibrary.shapeSquare'),
  };
  const themeLabel = (value: string) => (value === 'default' ? translateCopy('imagelibrary.themeDefault') : value);
  const filterChips: Array<Readonly<{ group: string; label: string; remove: () => void }>> = [
    ...(filter.formats.length > 0
      ? [{ group: 'format', label: filter.formats.join(', '), remove: () => changeFilter({ ...filter, formats: [] }) }]
      : []),
    ...(filter.shape === 'any'
      ? []
      : [{ group: 'shape', label: shapeLabels[filter.shape], remove: () => changeFilter({ ...filter, shape: 'any' }) }]),
    ...(filter.themes.length > 0
      ? [{ group: 'theme', label: filter.themes.map(themeLabel).join(', '), remove: () => changeFilter({ ...filter, themes: [] }) }]
      : []),
  ];
  const currentIssues = current ? issuesById.get(current.assetId) ?? NO_ISSUES : NO_ISSUES;

  const railNode = (key: string, label: string, count: number, value: ImageLibraryScope, depth: number, open: boolean) => (
    <Tooltip key={key}>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="c-node"
          style={depth > 0 ? { paddingInlineStart: `${0.5 + depth}rem` } : undefined}
          aria-current={scope === value ? 'true' : undefined}
          onClick={() => pickScope(value)}
        >
          <span className="c-node__chev">{open ? <ChevronDown aria-hidden="true" /> : null}</span>
          <span className="c-node__label">{label}</span>
          <small>{count}</small>
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">{translateCopy('imagelibrary.nodeTitle', { label, count })}</TooltipContent>
    </Tooltip>
  );

  return (
    <div
      id="asset-library-title"
      className={`c-lib c-panel${dropActive ? ' is-drop' : ''}`}
      tabIndex={-1}
      aria-label={translateCopy('assetstylesworkspace.imageLibrary')}
      onDragEnter={handleDragEnter}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) event.preventDefault();
      }}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPaste={handlePaste}
    >
      <nav className="c-lib__rail" aria-label={translateCopy('imagelibrary.imageFolders')}>
        {viewNodes.map((node) => railNode(node.value, node.label, node.count, node.value, 0, false))}
        {tree.length > 0 ? <p>{translateCopy('imagelibrary.folders')}</p> : null}
        {rows.map((row) => row.kind === 'folder'
          ? railNode(row.node.path, row.node.name, row.node.count, row.node.path, row.node.depth, row.open)
          : (
            <Tooltip key={`${row.parent.path}/…`}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  className="c-node"
                  style={{ paddingInlineStart: `${0.5 + row.depth}rem` }}
                  onClick={() => setRailExpanded((currentSet) => new Set(currentSet).add(row.parent.path))}
                >
                  <span className="c-node__chev" />
                  <span className="c-node__label">{translateCopy('imagelibrary.moreFolders', { count: row.folders, folder: row.parent.name })}</span>
                  <small>{row.images}</small>
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">{translateCopy('imagelibrary.showEveryFolder', { folder: folderDisplayPath(row.parent.path) })}</TooltipContent>
            </Tooltip>
          ))}
      </nav>

      <div className="c-lib__main">
        <div className="c-ed-toolbar">
          {selecting ? (
            <>
              <Checkbox
                checked={allChecked ? true : checked.size > 0 ? 'indeterminate' : false}
                aria-label={translateCopy('imagelibrary.selectAllShown')}
                disabled={list.length === 0}
                onCheckedChange={(value) => setChecked(new Set(value === true ? list.map((asset) => asset.assetId) : []))}
              />
              <span className="c-sel-count" role="status">{translateCopy('imagelibrary.selected', { count: checked.size })}</span>
              <span className="c-ed-toolbar__end">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="c-ed-danger"
                      aria-label={translateCopy('imagelibrary.deleteSelected')}
                      disabled={!canAct || checked.size === 0}
                      onClick={() => onDelete(checkedAssets.filter((asset) => asset.path !== WORKSHOP_DYMOD_COVER_ASSET_PATH))}
                    >
                      <Trash />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top">{translateCopy('imagelibrary.deleteSelected')}</TooltipContent>
                </Tooltip>
                <Button type="button" variant="outline" size="sm" onClick={toggleSelecting}>{translateCopy('imagelibrary.done')}</Button>
              </span>
            </>
          ) : (
            <>
              <div className="c-search">
                <Search aria-hidden="true" />
                <input
                  ref={searchRef}
                  type="search"
                  placeholder={translateCopy('imagelibrary.searchPlaceholder')}
                  aria-label={translateCopy('imagelibrary.searchLabel')}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.currentTarget.value);
                    setGroupLimit(GROUP_PAGE);
                  }}
                />
                <kbd className="c-kbd">/</kbd>
                <span className="c-search__end">
                  <Popover open={filterOpen} onOpenChange={setFilterOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="c-filter-btn c-search__filter"
                        aria-label={filterLabel}
                        title={filterLabel}
                      >
                        <ListFilter aria-hidden="true" />
                        {filtersOn > 0 ? <span className="c-icon-btn__badge">{filtersOn}</span> : null}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      align="end"
                      side="bottom"
                      className="c-filter-pop"
                      aria-label={translateCopy('imagelibrary.filterImages')}
                    >
                      <div className="c-filter-pop__head">
                        <h3>{translateCopy('imagelibrary.filter')}</h3>
                        <Button type="button" variant="ghost" size="sm" disabled={filtersOn === 0} onClick={() => changeFilter(NO_IMAGE_FILTER)}>
                          {translateCopy('imagelibrary.clear')}
                        </Button>
                      </div>
                      {formatOptions.length > 1 ? (
                        <div className="c-field">
                          <span className="c-label">{translateCopy('imagelibrary.format')}</span>
                          <div className="c-chip-row">
                            {formatOptions.map((option) => (
                              <button
                                key={option.value}
                                type="button"
                                className="c-chip-toggle"
                                aria-pressed={filter.formats.includes(option.value)}
                                title={option.value}
                                onClick={() => changeFilter({ ...filter, formats: toggleFilterValue(filter.formats, option.value) })}
                              >
                                {option.value}
                                <small>{option.count}</small>
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}
                      <div className="c-field">
                        <span className="c-label">{translateCopy('imagelibrary.shape')}</span>
                        <div className="c-segmented c-segmented--fill" role="group" aria-label={translateCopy('imagelibrary.shape')}>
                          {SHAPES.map((value) => (
                            <button
                              key={value}
                              type="button"
                              className="c-segmented__item"
                              aria-pressed={filter.shape === value}
                              onClick={() => changeFilter({ ...filter, shape: value })}
                            >
                              {shapeLabels[value]}
                            </button>
                          ))}
                        </div>
                      </div>
                      {themeOptions.length > 0 ? (
                        <div className="c-field">
                          <span className="c-label">
                            {translateCopy('imagelibrary.theme')}
                            <span className="c-label__aside">{translateCopy('imagelibrary.characterImages')}</span>
                          </span>
                          <div className="c-chip-row">
                            {themeOptions.map((option) => (
                              <button
                                key={option.value}
                                type="button"
                                className="c-chip-toggle"
                                aria-pressed={filter.themes.includes(option.value)}
                                title={themeLabel(option.value)}
                                onClick={() => changeFilter({ ...filter, themes: toggleFilterValue(filter.themes, option.value) })}
                              >
                                {themeLabel(option.value)}
                                <small>{option.count}</small>
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}
                      <div className="c-filter-pop__foot">
                        <Button type="button" onClick={() => setFilterOpen(false)}>
                          {list.length === 1
                            ? translateCopy('imagelibrary.showOneImage')
                            : translateCopy('imagelibrary.showImages', { count: list.length })}
                        </Button>
                      </div>
                    </PopoverContent>
                  </Popover>
                </span>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="c-sort"
                    aria-label={translateCopy('imagelibrary.sortBy', { sort: sortLabels[sort] })}
                    title={translateCopy('imagelibrary.sortBy', { sort: sortLabels[sort] })}
                  >
                    <ArrowDownWideNarrow aria-hidden="true" />
                    <span className="c-btn-text">{sortLabels[sort]}</span>
                    <ChevronDown aria-hidden="true" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="c-ed-menu">
                  <p className="c-ed-menu__label">{translateCopy('imagelibrary.sort')}</p>
                  <DropdownMenuRadioGroup value={sort} onValueChange={(value) => setSort(value as ImageSort)}>
                    {(Object.keys(sortLabels) as ImageSort[]).map((value) => (
                      <DropdownMenuRadioItem key={value} value={value}>{sortLabels[value]}</DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={translateCopy('imagelibrary.selectImages')}
                    disabled={assets.length === 0}
                    onClick={toggleSelecting}
                  >
                    <ListChecks />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">{translateCopy('imagelibrary.selectImages')}</TooltipContent>
              </Tooltip>
              <Button
                type="button"
                className="c-upload"
                aria-label={translateCopy('imagelibrary.uploadImages')}
                disabled={!canAct}
                onClick={() => uploadRef.current?.click()}
              >
                <ImagePlus />
                <span className="c-btn-text">{translateCopy('assetstylesworkspace.uploadImage')}</span>
              </Button>
            </>
          )}
          <input
            ref={uploadRef}
            className="c-assets-file-input"
            type="file"
            accept={WORKSHOP_IMAGE_ACCEPT}
            multiple
            tabIndex={-1}
            aria-hidden="true"
            data-testid="asset-upload-input"
            onChange={chooseUploads}
          />
          <input
            ref={replaceRef}
            className="c-assets-file-input"
            type="file"
            accept={WORKSHOP_IMAGE_ACCEPT}
            tabIndex={-1}
            aria-hidden="true"
            data-testid="asset-replace-input"
            onChange={chooseReplacement}
          />
        </div>
        {filterChips.length > 0 ? (
          <div className="c-filter-chips" role="group" aria-label={translateCopy('imagelibrary.filters')}>
            {filterChips.map((chip) => (
              <span key={chip.group} className="c-filter-chip" title={chip.label}>
                <span className="c-filter-chip__label">{chip.label}</span>
                <button
                  type="button"
                  aria-label={translateCopy('imagelibrary.removeFilter', { label: chip.label })}
                  onClick={chip.remove}
                >
                  <X aria-hidden="true" />
                </button>
              </span>
            ))}
            <Button type="button" variant="ghost" size="sm" onClick={() => changeFilter(NO_IMAGE_FILTER)}>
              {translateCopy('imagelibrary.clearAll')}
            </Button>
          </div>
        ) : null}
        <div className="c-lib__crumb">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="c-lib__folder-btn"
                aria-label={translateCopy('imagelibrary.folderMenu', { folder: crumb })}
                title={crumb}
              >
                <Folder aria-hidden="true" />
                <span>{crumb}</span>
                <ChevronDown aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="c-ed-menu c-folder-menu">
              <DropdownMenuRadioGroup value={scope} onValueChange={pickScope}>
                {viewNodes.map((node) => (
                  <DropdownMenuRadioItem key={node.value} value={node.value} className="c-folder-item">
                    <span className="c-folder-item__label">{node.label}</span>
                    <small>{node.count}</small>
                  </DropdownMenuRadioItem>
                ))}
                {tree.length > 0 ? <p className="c-ed-menu__label">{translateCopy('imagelibrary.folders')}</p> : null}
                {rows.map((row) => row.kind === 'folder' ? (
                  <DropdownMenuRadioItem
                    key={row.node.path}
                    value={row.node.path}
                    className="c-folder-item"
                    style={folderIndent(row.node.depth)}
                    title={folderDisplayPath(row.node.path)}
                  >
                    <span className="c-folder-item__label">{row.node.name}</span>
                    <small>{row.node.count}</small>
                  </DropdownMenuRadioItem>
                ) : (
                  <DropdownMenuItem
                    key={`${row.parent.path}/…`}
                    className="c-folder-item"
                    style={folderIndent(row.depth)}
                    title={translateCopy('imagelibrary.showEveryFolder', { folder: folderDisplayPath(row.parent.path) })}
                    onSelect={(event) => {
                      event.preventDefault();
                      setRailExpanded((currentSet) => new Set(currentSet).add(row.parent.path));
                    }}
                  >
                    <span className="c-folder-item__label">
                      {translateCopy('imagelibrary.moreFolders', { count: row.folders, folder: row.parent.name })}
                    </span>
                    <small>{row.images}</small>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <span className="c-lib__crumb-text" title={crumb}>
            <Folder aria-hidden="true" />
            <span>{crumb}</span>
          </span>
          <span className="c-lib__count">{countLabel}</span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                className="c-lib__fold"
                aria-label={translateCopy(fold.anyOpen ? 'imagegroups.collapseAll' : 'imagegroups.expandAll')}
                disabled={shownGroups.length === 0}
                onClick={fold.toggleAll}
              >
                {fold.anyOpen ? <ChevronsDownUp /> : <ChevronsUpDown />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">
              {translateCopy('imagegroups.foldAllHint', {
                action: translateCopy(fold.anyOpen ? 'imagegroups.collapseAll' : 'imagegroups.expandAll'),
              })}
            </TooltipContent>
          </Tooltip>
        </div>
        <div className="c-lib__body">
          <ImageFolderGroups
            fold={fold}
            groups={shownGroups}
            perGroup={PER_GROUP}
            openGroups={openGroups}
            onToggleOpen={(key) => setOpenGroups((currentSet) => {
              const next = new Set(currentSet);
              if (next.has(key)) next.delete(key);
              else next.add(key);
              return next;
            })}
            headExtra={selecting ? (group) => {
              const ids = group.images.map((asset) => asset.assetId);
              const count = ids.filter((id) => checked.has(id)).length;
              return (
                <span className="c-group__all">
                  <Checkbox
                    checked={count === ids.length ? true : count > 0 ? 'indeterminate' : false}
                    aria-label={translateCopy('imagelibrary.selectAllIn', { count: ids.length, folder: folderDisplayPath(group.key) })}
                    onCheckedChange={() => toggleChecked(ids, count !== ids.length)}
                  />
                </span>
              );
            } : undefined}
            renderTile={(asset) => {
              const isCurrent = current?.assetId === asset.assetId;
              const tileTheme = imageTheme(asset.path);
              const meta = `${asset.width} × ${asset.height}`;
              return (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <div className={`c-tile${isCurrent ? ' is-current' : ''}`}>
                      {selecting ? (
                        <span className="c-tile__check">
                          <Checkbox
                            checked={checked.has(asset.assetId)}
                            aria-label={translateCopy('imagelibrary.selectImage', { name: asset.label })}
                            onCheckedChange={(value) => toggleChecked([asset.assetId], value === true)}
                          />
                        </span>
                      ) : null}
                      <button
                        type="button"
                        id={`authoring-asset-${asset.assetId}`}
                        className="c-shot"
                        aria-pressed={selecting ? checked.has(asset.assetId) : isCurrent}
                        onClick={() => {
                          if (selecting) toggleChecked([asset.assetId], !checked.has(asset.assetId));
                          else setCurrentId(asset.assetId);
                        }}
                      >
                        {/* Authenticated media bypasses Next's server-side image optimizer. */}
                        <img
                          src={draftAssetPreviewPath(asset.previewTarget)}
                          alt={asset.label}
                          width={asset.width}
                          height={asset.height}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                        />
                        {tileTheme ? <span className="c-theme-tag">{tileTheme}</span> : null}
                      </button>
                      {asset.source === 'draft_private'
                        ? <Badge variant="success" className="c-tile__flag">{translateCopy('imagelibrary.new')}</Badge>
                        : null}
                      <b>{asset.label}</b>
                      <small>{meta}</small>
                    </div>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    <span className="c-picker__tip">
                      <b>{asset.label}</b>
                      <code>{asset.path}</code>
                      <span>{meta} · {formatBytes(asset.byteLength)}</span>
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
          {list.length === 0 ? (
            <p className="c-list-empty">
              {assets.length === 0
                ? translateCopy('assetstylesworkspace.noImagesUploadedYet')
                : translateCopy('imagelibrary.noImagesMatch')}
            </p>
          ) : null}
        </div>
      </div>

      {current ? (
        <aside className="c-inspector" aria-label={translateCopy('imagelibrary.imageDetails')}>
          <div className="c-shot c-inspector__preview">
            <img
              src={draftAssetPreviewPath(current.previewTarget)}
              alt=""
              width={current.width}
              height={current.height}
              referrerPolicy="no-referrer"
            />
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <h4 id={`authoring-asset-${current.assetId}-label`} tabIndex={0}>{current.label}</h4>
            </TooltipTrigger>
            <TooltipContent side="top">{current.label}</TooltipContent>
          </Tooltip>
          <dl className="c-kv">
            <dt>{translateCopy('assetstylesworkspace.filePath')}</dt>
            <dd>
              <Tooltip>
                <TooltipTrigger asChild><code tabIndex={0}>{current.path}</code></TooltipTrigger>
                <TooltipContent side="top">{current.path}</TooltipContent>
              </Tooltip>
            </dd>
            <dt>{translateCopy('imagelibrary.size')}</dt>
            <dd>{current.width} × {current.height} · {formatBytes(current.byteLength)} · {imageFormat(current)}</dd>
            <dt>{translateCopy('imagelibrary.status')}</dt>
            <dd>{translateCopy(current.source === 'draft_private' ? 'imagelibrary.newInThisDraft' : 'imagelibrary.published')}</dd>
            {identical.length > 0 ? (
              <>
                <dt>{translateCopy('imagelibrary.sameFile')}</dt>
                {identical.map((asset) => (
                  <dd key={asset.assetId}>
                    <Button type="button" variant="link" size="sm" className="c-kv__link" title={asset.path} onClick={() => setCurrentId(asset.assetId)}>
                      {asset.path}
                    </Button>
                  </dd>
                ))}
              </>
            ) : null}
          </dl>
          {identical.length > 0 ? <p className="c-hint">{translateCopy('imagelibrary.sameFileHint')}</p> : null}
          {currentIssues.length > 0 ? (
            <FieldIssueList className="c-assets-issues" id={`asset-issues-${current.assetId}`} issues={currentIssues} />
          ) : null}
          {current.path === WORKSHOP_DYMOD_COVER_ASSET_PATH ? (
            <p className="c-hint">{translateCopy('assetcardcontent.manageTheCoverInBasicInformation')}</p>
          ) : (
            <>
              <div className="c-inspector__actions">
                <Button
                  id={`authoring-asset-${current.assetId}-rename`}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={!canAct}
                  onClick={() => onRename(current)}
                >
                  {translateCopy('assetcardcontent.changePath')}
                </Button>
                <Button type="button" variant="outline" size="sm" disabled={!canAct} onClick={() => replaceRef.current?.click()}>
                  {translateCopy('imagelibrary.replaceFile')}
                </Button>
                <Button type="button" variant="destructive" size="sm" disabled={!canAct} onClick={() => onDelete([current])}>
                  {translateCopy('assetcardcontent.delete')}
                </Button>
              </div>
              <p className="c-hint">{translateCopy('imagelibrary.deleteHint')}</p>
            </>
          )}
        </aside>
      ) : null}
    </div>
  );
}
