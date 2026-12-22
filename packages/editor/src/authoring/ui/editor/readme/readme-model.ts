import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';
import {
  tryResolvePackageResourceReference,
  WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH,
} from '@daoyuan/domain/mod-content';

import { inImageScope } from '../assets/image-library';

/** Images in the Insert image grid are paged this many at a time. */
export const README_INSERT_PAGE_SIZE = 24;

interface ReadmeOutlineItem {
  text: string;
  level: 1 | 2 | 3;
  /** One-based source line. */
  line: number;
}

const HEADING = /^(#{1,3}) +(.+?)(?: +#+)? *$/u;
const FENCE = /^ {0,3}(`{3,}|~{3,})/u;
const IMAGE = /!\[[^\]]*\]\(([^)]*)\)/gu;

export interface ReadmeFacts {
  lineCount: number;
  /** Level 1 to 3 ATX headings. */
  outline: ReadmeOutlineItem[];
  /** Image references, counted each time they occur. */
  imageCount: number;
  /** Package paths of the referenced images. */
  imagePaths: ReadonlySet<string>;
}

/** Lines, outline and image references of a README in one pass; fenced code holds neither headings nor images. */
export function readmeFacts(readme: string): ReadmeFacts {
  const lines = readme.split('\n');
  const outline: ReadmeOutlineItem[] = [];
  const imagePaths = new Set<string>();
  let imageCount = 0;
  let fence: string | null = null;
  lines.forEach((line, index) => {
    const fenceMatch = FENCE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      if (fence === null) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      return;
    }
    if (fence !== null) return;
    const heading = HEADING.exec(line);
    if (heading) {
      outline.push({
        text: heading[2]!,
        level: heading[1]!.length as 1 | 2 | 3,
        line: index + 1,
      });
    }
    for (const match of line.matchAll(IMAGE)) {
      imageCount += 1;
      const reference = match[1]!.trim().split(/\s+/u)[0] ?? '';
      const path = tryResolvePackageResourceReference(WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH, reference);
      if (path) imagePaths.add(path);
    }
  });
  return { lineCount: lines.length, outline, imageCount, imagePaths };
}

/** The first two segments of an image's folder, such as `assets/characters`. */
export function assetTopFolder(path: string): string {
  return path.split('/').slice(0, -1).slice(0, 2).join('/');
}

export type ReadmeImageScope = 'all' | 'readme' | 'new' | `folder:${string}`;

export interface ReadmeImageScopeOption {
  value: ReadmeImageScope;
  /** The top folder for folder scopes. */
  folder: string | null;
  count: number;
}

function inScope(
  asset: WorkshopAuthoringAssetDescriptorV1,
  scope: ReadmeImageScope,
  inReadme: ReadonlySet<string>,
): boolean {
  if (scope === 'all') return true;
  if (scope === 'readme') return inReadme.has(asset.path);
  if (scope === 'new') return inImageScope(asset, 'new');
  return assetTopFolder(asset.path) === scope.slice('folder:'.length);
}

/** The scopes of the Insert image grid with their counts, tallied in one pass over the images. */
export function readmeImageScopes(
  assets: readonly WorkshopAuthoringAssetDescriptorV1[],
  inReadme: ReadonlySet<string>,
): ReadmeImageScopeOption[] {
  let readme = 0;
  let fresh = 0;
  const folders = new Map<string, number>();
  for (const asset of assets) {
    if (inReadme.has(asset.path)) readme += 1;
    if (inImageScope(asset, 'new')) fresh += 1;
    const folder = assetTopFolder(asset.path);
    folders.set(folder, (folders.get(folder) ?? 0) + 1);
  }
  return [
    { value: 'all', folder: null, count: assets.length },
    { value: 'readme', folder: null, count: readme },
    { value: 'new', folder: null, count: fresh },
    ...[...folders].map(([folder, count]) => ({ value: `folder:${folder}` as const, folder, count })),
  ];
}

export function filterInsertableImages(
  assets: readonly WorkshopAuthoringAssetDescriptorV1[],
  query: string,
  scope: ReadmeImageScope,
  inReadme: ReadonlySet<string>,
): WorkshopAuthoringAssetDescriptorV1[] {
  const needle = query.trim().toLowerCase();
  // A search may run from the end of the label into the path.
  return assets.filter((asset) => (
    inScope(asset, scope, inReadme)
    && `${asset.label} ${asset.path}`.toLowerCase().includes(needle)
  ));
}

/** Appends an image reference after the README's last non-blank line. */
export function appendReadmeImage(
  readme: string,
  asset: Pick<WorkshopAuthoringAssetDescriptorV1, 'label' | 'path'>,
): string {
  const body = readme.replace(/\s*$/u, '');
  return `${body ? `${body}\n\n` : ''}![${asset.label}](${asset.path})\n`;
}
