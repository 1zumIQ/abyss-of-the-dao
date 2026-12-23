import type { FortuneCategoryId } from '@daoyuan/content/fortune/domain';
import { fortuneIndexPath } from '@daoyuan/content/fortune/routes';
import type { VersionKey } from '@daoyuan/content/versioning';

/** The Markdown directory of every published source. */
export const MARKDOWN_ROOT_PATH = '/md';

/** The Markdown representation of a public page: its path under `/md`. */
export function markdownPath<Path extends `/${string}`>(page: Path): `${typeof MARKDOWN_ROOT_PATH}${Path}` {
  return `${MARKDOWN_ROOT_PATH}${page}`;
}

/** A version's character directory. Its page is the version's gallery, which `/md/<version>` represents. */
export function characterDirectoryMarkdownPath(version: VersionKey): `/md/${VersionKey}/characters` {
  return `/md/${version}/characters`;
}

/** One category of a version's fortunes, which the HTML page shows as a filter. */
export function fortuneCategoryMarkdownPath(version: VersionKey, category: FortuneCategoryId): `/md/${string}` {
  return `${markdownPath(fortuneIndexPath(version))}/${category}`;
}

/** Canonical absolute URL of a public path under the App-selected site URL. */
export function absolutePublicUrl(siteUrl: URL, path: string): string {
  return new URL(path, siteUrl).toString();
}
