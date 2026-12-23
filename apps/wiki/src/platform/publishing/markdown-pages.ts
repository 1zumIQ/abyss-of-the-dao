import { isBuiltinDetailPath, workshopRouteKindOfPath, WORKSHOP_WIKI_PATH } from '@daoyuan/content/wiki-dataset/routes';
import { publicPathname } from '@daoyuan/i18n/routing';
import { markdownPath } from '@daoyuan/publishing/paths';

/** A version's gallery, Lore index, Lore category or fortunes page. */
const BUILTIN_LIST_PATH = /^\/v\d+(?:\/lore(?:\/[^/]+)?|\/fortunes)?$/u;

/**
 * The Markdown document that represents a page, by the page's pathname in any
 * locale: one document for every language, because entries have one text. The
 * landing page answers with the reading guide. Null for a page without a
 * document. The Worker negotiates by this rule, the request proxy varies by it
 * and page metadata advertises it. The document's own handler rejects a
 * version or entry that is not published.
 */
export function markdownPathOfPage(pathname: string): `/${string}` | null {
  const page = publicPathname(pathname) as `/${string}`;
  if (page === '/') return '/llms.txt';
  const isWorkshopPage = page === WORKSHOP_WIKI_PATH
    || (workshopRouteKindOfPath(page) !== null && /^(?:\/[^/]+){2,3}$/u.test(page));
  return isWorkshopPage || BUILTIN_LIST_PATH.test(page) || isBuiltinDetailPath(page) ? markdownPath(page) : null;
}
