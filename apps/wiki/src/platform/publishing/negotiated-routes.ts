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
