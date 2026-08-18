import 'server-only';

import { resolveMetadataBaseUrl } from './site-url';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import type { LoreRecord } from '@daoyuan/catalog/lore/domain';
import { loreEntryPath } from '@daoyuan/catalog/lore/routes';

export function characterMarkdownPath(version: VersionKey, name: string): `/md/${VersionKey}/characters/${string}` {
  return `/md/${version}/characters/${encodeURIComponent(name)}`;
}

export function loreMarkdownPath(version: VersionKey, entry: Pick<LoreRecord, 'id' | 'category' | 'title'>): `/md/${VersionKey}/lore/${string}/${string}` {
  const publicPath = loreEntryPath(version, entry);
  return `/md${publicPath}` as `/md/${VersionKey}/lore/${string}/${string}`;
}

export function negotiatedMarkdownPath(
  pathname: string,
  acceptsMarkdown: boolean,
  enabled: boolean,
): string | undefined {
  if (!enabled || !acceptsMarkdown) return undefined;

  if (pathname === '/') return '/llms.txt';

  if (isMarkdownNegotiatedPath(pathname)) {
    return `/md/negotiated${pathname}`;
  }

  return undefined;
}

export function isMarkdownNegotiatedPath(pathname: string): boolean {
  return pathname === '/'
    || /^\/v\d+\/characters\/[^/]+$/u.test(pathname)
    || /^\/v\d+\/lore\/[^/]+\/[^/]+$/u.test(pathname);
}

export function absoluteAgentUrl(path: string): string {
  return new URL(path, resolveMetadataBaseUrl()).toString();
}
