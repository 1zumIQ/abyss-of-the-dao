import { hasUrlScheme } from '@daoyuan/domain/mod-content';

/**
 * The single protocol policy for external links embedded in Workshop Markdown.
 * Images and other resource kinds remain subject to their stricter closure rules.
 */
export function isSafeWorkshopMarkdownExternalLink(destination: string): boolean {
  if (!hasUrlScheme(destination)) return false;
  try {
    const url = new URL(destination);
    return url.protocol === 'http:'
      || url.protocol === 'https:'
      || url.protocol === 'mailto:';
  } catch {
    return false;
  }
}
