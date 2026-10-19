export const WIKI_SITE_NAME = "Daoyuan WIKI";

export function formatWikiTitle(...parts: string[]): string {
  return [...parts, WIKI_SITE_NAME].join(' - ');
}
