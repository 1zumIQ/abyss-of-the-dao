import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';
import {
  tryResolvePackageResourceReference,
  WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH,
} from '@daoyuan/domain/mod-content';

/** Images in the Insert image grid are paged this many at a time. */
export const README_INSERT_PAGE_SIZE = 24;

export interface ReadmeOutlineItem {
  text: string;
  level: 1 | 2 | 3;
  /** One-based source line. */
  line: number;
}

const HEADING = /^(#{1,3}) +(.+?)(?: +#+)? *$/u;
const FENCE = /^ {0,3}(`{3,}|~{3,})/u;
const IMAGE = /!\[[^\]]*\]\(([^)]*)\)/gu;

/** Level 1 to 3 ATX headings, outside fenced code. */
export function readmeOutline(readme: string): ReadmeOutlineItem[] {
  const items: ReadmeOutlineItem[] = [];
  let fence: string | null = null;
  readme.split('\n').forEach((line, index) => {
    const fenceMatch = FENCE.exec(line);
    if (fenceMatch) {
      const marker = fenceMatch[1]!;
      if (fence === null) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      return;
    }
    if (fence !== null) return;
    const heading = HEADING.exec(line);
    if (!heading) return;
    items.push({
      text: heading[2]!,
      level: heading[1]!.length as 1 | 2 | 3,
      line: index + 1,
    });
  });
  return items;
}

export function readmeLineCount(readme: string): number {
  return readme.split('\n').length;
}

export function readmeImageCount(readme: string): number {
  return readme.match(IMAGE)?.length ?? 0;
}

/** Package paths of the images the README references. */
export function readmeImagePaths(readme: string): ReadonlySet<string> {
  const paths = new Set<string>();
  for (const match of readme.matchAll(IMAGE)) {
    const reference = match[1]!.trim().split(/\s+/u)[0] ?? '';
    const path = tryResolvePackageResourceReference(WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH, reference);
    if (path) paths.add(path);
  }
  return paths;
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
  if (scope === 'new') return asset.source === 'draft_private';
  return assetTopFolder(asset.path) === scope.slice('folder:'.length);
}

export function readmeImageScopes(
  assets: readonly WorkshopAuthoringAssetDescriptorV1[],
  inReadme: ReadonlySet<string>,
): ReadmeImageScopeOption[] {
  const count = (scope: ReadmeImageScope) => assets.filter((asset) => inScope(asset, scope, inReadme)).length;
  const folders = [...new Set(assets.map((asset) => assetTopFolder(asset.path)))];
  return [
    ...(['all', 'readme', 'new'] as const).map((value) => ({ value, folder: null, count: count(value) })),
    ...folders.map((folder) => {
      const value = `folder:${folder}` as const;
      return { value, folder, count: count(value) };
    }),
  ];
}

export function filterInsertableImages(
  assets: readonly WorkshopAuthoringAssetDescriptorV1[],
  query: string,
  scope: ReadmeImageScope,
  inReadme: ReadonlySet<string>,
): WorkshopAuthoringAssetDescriptorV1[] {
  const needle = query.trim().toLowerCase();
  return assets.filter((asset) => (
    inScope(asset, scope, inReadme)
    && (!needle || `${asset.label} ${asset.path}`.toLowerCase().includes(needle))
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
