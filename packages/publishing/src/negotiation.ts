const MARKDOWN_MEDIA_TYPE = 'text/markdown';
const QUALITY_VALUE_PATTERN = /^(?:0(?:\.\d{0,3})?|1(?:\.0{0,3})?)$/u;

/** Whether an Accept header asks for the Markdown representation. */
export function acceptsAgentMarkdown(accept: string | null): boolean {
  if (!accept) return false;

  return accept.split(',').some((range) => {
    const [rawMediaType, ...rawParameters] = range.split(';');
    if (rawMediaType?.trim().toLowerCase() !== MARKDOWN_MEDIA_TYPE) return false;

    const qualityParameter = rawParameters.find((parameter) => {
      const separator = parameter.indexOf('=');
      return separator >= 0
        && parameter.slice(0, separator).trim().toLowerCase() === 'q';
    });
    if (!qualityParameter) return true;

    const quality = qualityParameter.slice(qualityParameter.indexOf('=') + 1).trim();
    return QUALITY_VALUE_PATTERN.test(quality) && Number(quality) > 0;
  });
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
