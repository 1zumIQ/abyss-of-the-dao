export const WIKI_SITE_NAME = '《道渊》WIKI';

export function formatWikiTitle(...parts: string[]): string {
  return [...parts, WIKI_SITE_NAME].join(' - ');
}
