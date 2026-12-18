'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import {
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Folder,
  ImagePlus,
  ListChecks,
  ListFilter,
  Search,
  Trash,
} from 'lucide-react';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
} from 'react';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Checkbox } from '@daoyuan/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@daoyuan/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@daoyuan/ui/tooltip';
import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';

import { draftAssetPreviewPath } from '../../api/asset-preview';
import type { AuthoringIssue } from '../AuthoringIssues';
import { FieldIssueList } from '../FieldIssueList';
import { WORKSHOP_IMAGE_ACCEPT, formatBytes } from './asset-files';
import { ImageFolderGroups } from './ImageFolderGroups';
import {
  folderDisplayPath,
  groupImages,
  imageFolderTree,
  imageFormat,
  imageGroupKey,
  imageRailRows,
  imageTheme,
  inImageScope,
  matchesImageQuery,
  sortImages,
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

/** The rail views that are not a folder; uploads from them go to `assets`. */
function isViewScope(scope: ImageLibraryScope): scope is 'all' | 'new' | 'top' {
  return scope === 'all' || scope === 'new' || scope === 'top';
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement
    && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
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
  const [theme, setTheme] = useState('');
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
  const themes = useMemo(() => [...new Set(assets.map((asset) => imageTheme(asset.path)).filter(Boolean))].sort(), [assets]);
  const list = useMemo(() => sortImages(assets.filter((asset) => (
    inImageScope(asset, scope) && matchesImageQuery(asset, query) && (!theme || imageTheme(asset.path) === theme)
  )), sort), [assets, query, scope, sort, theme]);
  const groups = useMemo(() => groupImages(list), [list]);
  const [groupLimit, setGroupLimit] = useState(() => (
    Math.max(GROUP_PAGE, groups.findIndex((group) => group.key === focusGroup) + 1)
  ));
  const shownGroups = groups.slice(0, groupLimit);
  const fold = useFolderFold(shownGroups.map((group) => group.key));
  const current = assets.find((asset) => asset.assetId === currentId) ?? list[0] ?? null;
  const canAct = editable && !busy;
  const uploadFolder = isViewScope(scope) ? 'assets' : scope;

  // "/" moves focus to the search field, as the hint inside it says.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  function pickScope(next: ImageLibraryScope) {
    setScope(next);
    setGroupLimit(GROUP_PAGE);
    const first = sortImages(assets.filter((asset) => inImageScope(asset, next)), sort)[0];
    if (first) setCurrentId(first.assetId);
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
    if (isTyping(event.target)) return;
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
    ? viewNodes.find((node) => node.value === scope)?.label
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
              <span className="c-sel-count">{translateCopy('imagelibrary.selected', { count: checked.size })}</span>
              <span className="c-ed-toolbar__end">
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
                <Button type="button" variant="outline" size="sm" onClick={toggleSelecting}>{translateCopy('imagelibrary.done')}</Button>
              </span>
            </>
          ) : (
            <>
              <label className="c-search">
                <Search />
                <input
                  ref={searchRef}
                  type="search"
                  placeholder={translateCopy('imagelibrary.searchImages', { count: assets.length })}
                  aria-label={translateCopy('imagelibrary.searchLabel')}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.currentTarget.value);
                    setGroupLimit(GROUP_PAGE);
                  }}
                />
                <kbd className="c-kbd">/</kbd>
              </label>
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="outline" size="icon" aria-label={translateCopy('imagelibrary.filterImages')}>
                        <ListFilter />
                      </Button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent side="top">{translateCopy('imagelibrary.filterHint')}</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="end">
                  <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
                    <DropdownMenuRadioItem value="">{translateCopy('imagelibrary.everyTheme')}</DropdownMenuRadioItem>
                    {themes.map((value) => <DropdownMenuRadioItem key={value} value={value}>{value}</DropdownMenuRadioItem>)}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              <DropdownMenu>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="ghost" size="sm" aria-label={translateCopy('imagelibrary.sortBy', { sort: sortLabels[sort] })}>
                        {sortLabels[sort]}
                        <ChevronDown />
                      </Button>
                    </DropdownMenuTrigger>
                  </TooltipTrigger>
                  <TooltipContent side="top">{translateCopy('imagelibrary.sort')}</TooltipContent>
                </Tooltip>
                <DropdownMenuContent align="end">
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
              <Button type="button" disabled={!canAct} onClick={() => uploadRef.current?.click()}>
                <ImagePlus />
                {translateCopy('assetstylesworkspace.uploadImage')}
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
        <div className="c-lib__crumb">
          <Folder aria-hidden="true" />
          <span>{crumb}</span>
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
          </dl>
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
