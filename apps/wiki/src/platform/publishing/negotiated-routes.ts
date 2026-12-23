import { isBuiltinDetailPath } from '@daoyuan/content/wiki-dataset/routes';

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
    || isBuiltinDetailPath(pathname)
    // Workshop details: the route's own handler rejects a segment that is no entry UUID.
    || /^\/(?:characters|lore)\/workshop\/[^/]+$/u.test(pathname);
}
