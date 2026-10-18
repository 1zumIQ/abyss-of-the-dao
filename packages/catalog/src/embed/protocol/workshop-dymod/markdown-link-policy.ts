const URL_SCHEME_PATTERN = /^[A-Za-z][A-Za-z\d+.-]*:/u;

/**
 * The single protocol policy for external links embedded in Workshop Markdown.
 * Images and other resource kinds remain subject to their stricter closure rules.
 */
export function isSafeWorkshopMarkdownExternalLink(destination: string): boolean {
  if (!URL_SCHEME_PATTERN.test(destination)) return false;
  try {
    const url = new URL(destination);
    return url.protocol === 'http:'
      || url.protocol === 'https:'
      || url.protocol === 'mailto:';
  } catch {
    return false;
  }
}
