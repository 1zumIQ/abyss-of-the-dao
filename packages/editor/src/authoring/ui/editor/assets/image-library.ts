import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import { WORKSHOP_ASSET_LABEL_MAX_LENGTH } from '@daoyuan/domain/mod-content/primitives';
import { identicalAssetGroups, type WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';

import { uniqueAssetPath } from './asset-files';

type Asset = WorkshopAuthoringAssetDescriptorV1;

/** The folder an image path sits in, without the trailing slash: `assets/a/b.webp` is in `assets/a`. */
function assetFolder(path: string): string {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? '' : path.slice(0, slash);
}

/** The file name without its folder or extension. */
function assetStem(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

/** A folder shown without the `assets/` root; the root itself is `assets`. */
export function folderDisplayPath(folder: string): string {
  return folder.replace(/^assets\/?/, '') || 'assets';
}

/**
 * Images group by their folder two levels below `assets/`, so a character's theme folders
 * (`assets/characters/su-wanqing/battle`) stay in the character's group.
 */
export function imageGroupKey(path: string): string {
  return assetFolder(path).split('/').slice(0, 3).join('/');
}

/** The part of the folder below its group, shown as a theme tag; `default` is not shown. */
export function imageTheme(path: string): string {
  const rest = assetFolder(path).split('/').slice(3).join('/');
  return rest === 'default' ? '' : rest;
}

/** Rail views: every image, the draft's new images, the top-level images, or one folder and its subfolders. */
export type ImageLibraryScope = 'all' | 'new' | 'top' | (string & {});

export function inImageScope(asset: Asset, scope: ImageLibraryScope): boolean {
  if (scope === 'all') return true;
  if (scope === 'new') return asset.source === 'draft_private';
  if (scope === 'top') return assetFolder(asset.path) === 'assets';
  const folder = assetFolder(asset.path);
  return folder === scope || folder.startsWith(`${scope}/`);
}

export function matchesImageQuery(asset: Asset, query: string): boolean {
  const needle = query.trim().toLowerCase();
  return !needle || asset.path.toLowerCase().includes(needle) || asset.label.toLowerCase().includes(needle);
}

export type ImageSort = 'path' | 'name' | 'size';

export function sortImages(assets: readonly Asset[], sort: ImageSort): Asset[] {
  const next = [...assets];
  if (sort === 'name') next.sort((a, b) => a.label.localeCompare(b.label) || a.path.localeCompare(b.path));
  else if (sort === 'size') next.sort((a, b) => b.byteLength - a.byteLength || a.path.localeCompare(b.path));
  else next.sort((a, b) => a.path.localeCompare(b.path));
  return next;
}

export interface ImageGroup {
  key: string;
  images: Asset[];
}

/** Groups in first-seen order, so a sorted list keeps its order across groups. */
export function groupImages(assets: readonly Asset[]): ImageGroup[] {
  const groups = new Map<string, Asset[]>();
  for (const asset of assets) {
    const key = imageGroupKey(asset.path);
    const list = groups.get(key);
    if (list) list.push(asset);
    else groups.set(key, [asset]);
  }
  return [...groups].map(([key, images]) => ({ key, images }));
}

export interface ImageFolderNode {
  path: string;
  name: string;
  depth: number;
  count: number;
  children: ImageFolderNode[];
}

/** The folder tree under `assets/`, each node counting the images in it and below it. */
export function imageFolderTree(assets: readonly Asset[]): ImageFolderNode[] {
  const root: ImageFolderNode = { path: 'assets', name: 'assets', depth: -1, count: 0, children: [] };
  for (const asset of assets) {
    const parts = assetFolder(asset.path).split('/').slice(1);
    let node = root;
    for (const [index, part] of parts.entries()) {
      const path = `${node.path}/${part}`;
      let child = node.children.find((candidate) => candidate.path === path);
      if (!child) {
        child = { path, name: part, depth: index, count: 0, children: [] };
        node.children.push(child);
      }
      child.count += 1;
      node = child;
    }
  }
  const sort = (nodes: ImageFolderNode[]) => {
    nodes.sort((a, b) => a.name.localeCompare(b.name));
    for (const node of nodes) sort(node.children);
  };
  sort(root.children);
  return root.children;
}

export type ImageRailRow =
  | Readonly<{ kind: 'folder'; node: ImageFolderNode; open: boolean }>
  | Readonly<{ kind: 'more'; parent: ImageFolderNode; folders: number; images: number; depth: number }>;

/** Siblings shown before a folder's list folds into a "… N more" row. */
const RAIL_SIBLINGS = 3;

/**
 * The rail's folder rows: top-level folders, with the children of every folder on the path to the
 * current scope. A long child list shows its first few and the current one, then a row for the rest,
 * unless the reader has expanded it.
 */
export function imageRailRows(
  tree: readonly ImageFolderNode[],
  scope: ImageLibraryScope,
  expanded: ReadonlySet<string>,
): ImageRailRow[] {
  const rows: ImageRailRow[] = [];
  const onPath = (node: ImageFolderNode) => scope === node.path || scope.startsWith(`${node.path}/`);
  const visit = (nodes: readonly ImageFolderNode[], parent: ImageFolderNode | null) => {
    const shown = parent && !expanded.has(parent.path) && nodes.length > RAIL_SIBLINGS + 1
      ? nodes.filter((node, index) => index < RAIL_SIBLINGS || onPath(node))
      : nodes;
    for (const node of shown) {
      const open = onPath(node) && node.children.length > 0;
      rows.push({ kind: 'folder', node, open });
      if (open) visit(node.children, node);
    }
    if (parent && shown.length < nodes.length) {
      const hidden = nodes.filter((node) => !shown.includes(node));
      rows.push({
        kind: 'more',
        parent,
        depth: parent.depth + 1,
        folders: hidden.length,
        images: hidden.reduce((sum, node) => sum + node.count, 0),
      });
    }
  };
  visit(tree, null);
  return rows;
}

/** Folder choices for the image picker: top folders two levels deep, then their subfolders. */
export function imagePickerFolders(assets: readonly Asset[]): Array<Readonly<{ value: string; count: number; nested: boolean }>> {
  const groups = new Map<string, number>();
  const nested = new Map<string, number>();
  for (const asset of assets) {
    const group = imageGroupKey(asset.path);
    groups.set(group, (groups.get(group) ?? 0) + 1);
    const folder = assetFolder(asset.path);
    if (folder !== group) nested.set(folder, (nested.get(folder) ?? 0) + 1);
  }
  const byName = ([a]: [string, number], [b]: [string, number]) => a.localeCompare(b);
  return [
    ...[...groups].sort(byName).map(([value, count]) => ({ value, count, nested: false })),
    ...[...nested].sort(byName).map(([value, count]) => ({ value, count, nested: true })),
  ];
}

/**
 * Folder slug and label for an uploaded file: the label keeps the file's own name, the path is made safe.
 * `folder` is `assets` or a folder of an existing image, so it is already canonical.
 */
export function uploadTarget(
  fileName: string,
  folder: string,
  takenPaths: readonly string[],
): Readonly<{ label: string; path: string }> {
  const stem = assetStem(fileName).trim();
  let label = '';
  for (const char of stem || 'image') {
    if (label.length + char.length > WORKSHOP_ASSET_LABEL_MAX_LENGTH) break;
    label += char;
  }
  const slug = stem
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^[-_]+|-+$/g, '')
    .slice(0, 64)
    .replace(/[-_]+$/, '') || 'image';
  return {
    label: label.trim() || 'image',
    path: uniqueAssetPath([...takenPaths, WORKSHOP_DYMOD_COVER_ASSET_PATH], `${folder}/${slug}.webp`),
  };
}

/** The images that already held the file of a new upload. Files that only the upload repeats keep its first one. */
export function pathsWithSameFile(assets: readonly Asset[], uploadedIds: readonly string[]): string[] {
  return identicalAssetGroups(assets).flatMap((group) => {
    const earlier = group.filter(({ assetId }) => !uploadedIds.includes(assetId));
    if (earlier.length === group.length) return [];
    return (earlier.length > 0 ? earlier : group.slice(0, 1)).map(({ path }) => path);
  });
}

export function imageFormat(asset: Asset): string {
  return asset.mimeType.replace(/^image\//, '').toUpperCase().replace('WEBP', 'WebP');
}

/** The formats the filter offers, in the order it shows them. */
const IMAGE_FORMATS = ['WebP', 'PNG', 'JPEG'] as const;

export type ImageShape = 'portrait' | 'landscape' | 'square';

export function imageShape(asset: Asset): ImageShape {
  if (asset.width === asset.height) return 'square';
  return asset.width > asset.height ? 'landscape' : 'portrait';
}

/**
 * The theme an image is filed under: the folder below its group (`battle`, or `default` for the default theme),
 * or '' for an image that sits in its group's own folder.
 */
export function imageFilterTheme(path: string): string {
  return assetFolder(path).split('/').slice(3).join('/');
}

/** Image filters: formats and themes match any chosen value; an empty list or `any` lets every image through. */
export interface ImageFilter {
  formats: readonly string[];
  shape: ImageShape | 'any';
  themes: readonly string[];
}

export type ImageFilterGroup = 'format' | 'shape' | 'theme';

export const NO_IMAGE_FILTER: ImageFilter = { formats: [], shape: 'any', themes: [] };

/** Whether an image passes the filter; `skip` leaves one group out, so that group's own counts stay reachable. */
export function passesImageFilter(asset: Asset, filter: ImageFilter, skip?: ImageFilterGroup): boolean {
  return (skip === 'format' || filter.formats.length === 0 || filter.formats.includes(imageFormat(asset)))
    && (skip === 'shape' || filter.shape === 'any' || imageShape(asset) === filter.shape)
    && (skip === 'theme' || filter.themes.length === 0 || filter.themes.includes(imageFilterTheme(asset.path)));
}

/** The number of filter groups that are on, shown on the filter button. */
export function imageFilterGroupsOn(filter: ImageFilter): number {
  return (filter.formats.length > 0 ? 1 : 0) + (filter.shape === 'any' ? 0 : 1) + (filter.themes.length > 0 ? 1 : 0);
}

export interface ImageFilterOption {
  value: string;
  /** Images that would show with this value, given the other groups' filters. */
  count: number;
}

/** Format choices: the formats the library holds, each counted in `shown` under the other groups' filters. */
export function imageFormatOptions(library: readonly Asset[], shown: readonly Asset[], filter: ImageFilter): ImageFilterOption[] {
  const held = new Set(library.map(imageFormat));
  return IMAGE_FORMATS.filter((format) => held.has(format)).map((value) => ({
    value,
    count: shown.filter((asset) => imageFormat(asset) === value && passesImageFilter(asset, filter, 'format')).length,
  }));
}

/** Theme choices: `default` first, then the library's other themes by name, counted like the formats. */
export function imageThemeOptions(library: readonly Asset[], shown: readonly Asset[], filter: ImageFilter): ImageFilterOption[] {
  const held = [...new Set(library.map((asset) => imageFilterTheme(asset.path)).filter(Boolean))]
    .sort((a, b) => (a === 'default' ? -1 : b === 'default' ? 1 : a.localeCompare(b)));
  return held.map((value) => ({
    value,
    count: shown.filter((asset) => imageFilterTheme(asset.path) === value && passesImageFilter(asset, filter, 'theme')).length,
  }));
}

/** Removes a value from a filter list, or adds it. */
export function toggleFilterValue(values: readonly string[], value: string): string[] {
  return values.includes(value) ? values.filter((candidate) => candidate !== value) : [...values, value];
}
