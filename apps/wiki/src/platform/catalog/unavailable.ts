import 'server-only';

import { WikiDatasetUnavailableError } from '@daoyuan/data/dataset-reader';
import { defineMessages, translate, type Locale } from '@daoyuan/i18n/core';
import { requestLocale } from '@daoyuan/i18n/routing';
import { logWikiServerFailure, WIKI_FAILURE_ID_HEADER } from '@daoyuan/wiki-observability/server';

import {
  catalogRequestUnavailability,
  markCatalogRequestUnavailable,
  runWithCatalogRequestScope,
} from './request-scope';

/**
 * Unusable published bytes answer an uncached, retryable 503: never an empty
 * page, a 404 or a stored response. See "KV consistency and ISR" in
 * docs/architecture/wiki-datasets-and-workshop-publishing.md.
 *
 * KV propagation is eventual, so the answer is retried after about one
 * pointer cache period.
 */
const WIKI_DATASET_RETRY_AFTER_SECONDS = 60;

const UNAVAILABLE_ERROR_NAME = 'WikiDatasetUnavailableError';
const MAX_CAUSE_DEPTH = 8;

/**
 * Whether an error, or an error in its `cause` chain, is the reader's
 * retryable error. An error that crossed a serialization boundary keeps only
 * its name.
 */
export function isWikiDatasetUnavailableError(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (typeof current !== 'object' || current === null || seen.has(current)) return false;
    if (current instanceof WikiDatasetUnavailableError) return true;
    if ((current as { name?: unknown }).name === UNAVAILABLE_ERROR_NAME) return true;
    seen.add(current);
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

const messages = defineMessages({
  en: {
    title: 'Temporarily unavailable',
    body: 'The Wiki is updating its content. Please try again in a minute.',
  },
  zh: {
    title: '暂时无法访问',
    body: '百科内容正在更新，请稍后重试。',
  },
});

/** A small self-contained page: the framework's own shell could not render. */
function unavailablePage(locale: Locale): string {
  const title = translate(messages, locale, 'title');
  return [
    '<!doctype html>',
    `<html lang="${locale}">`,
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex">',
    `<title>${title}</title>`,
    '<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;'
      + 'background:#fafafa;color:#222}main{max-width:32rem;padding:1.5rem;text-align:center}'
      + '@media (prefers-color-scheme:dark){body{background:#111;color:#eee}}</style>',
    '</head>',
    `<body><main><h1>${title}</h1><p>${translate(messages, locale, 'body')}</p></main></body>`,
    '</html>',
  ].join('');
}

/** A browser navigation for a document, not an RSC payload or a resource. */
function isDocumentRequest(request: Request): boolean {
  if (request.headers.get('RSC') === '1' || new URL(request.url).pathname.endsWith('.rsc')) return false;
  return (request.headers.get('Accept') ?? '').toLowerCase().includes('text/html');
}

/**
 * The uncached, retryable answer to published bytes that cannot be used right
 * now: a small page in the request's locale for a document, an empty body
 * otherwise.
 */
export function wikiDatasetUnavailableResponse(request: Request, failureId?: string): Response {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'CDN-Cache-Control': 'no-store',
    'Retry-After': String(WIKI_DATASET_RETRY_AFTER_SECONDS),
    'X-Robots-Tag': 'noindex',
  });
  if (failureId !== undefined) headers.set(WIKI_FAILURE_ID_HEADER, failureId);
  if (!isDocumentRequest(request)) return new Response(null, { status: 503, headers });

  const locale = requestLocale(request);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Content-Language', locale);
  return new Response(request.method === 'HEAD' ? null : unavailablePage(locale), { status: 503, headers });
}

/**
 * Runs one framework request in its catalog request scope and answers it with
 * the 503 when it met unusable published bytes: a failed (5xx) response of a
 * request the request-error hook marked, or the reader's error escaping the
 * framework. The hook already reported a marked request; an escaped error
 * that no hook saw is reported here, once.
 */
export function serveCatalogRequest(
  request: Request,
  handle: () => Response | Promise<Response>,
): Promise<Response> {
  return runWithCatalogRequestScope(async () => {
    let response: Response;
    try {
      response = await handle();
    } catch (error) {
      if (!isWikiDatasetUnavailableError(error)) throw error;
      if (catalogRequestUnavailability() === null) {
        markCatalogRequestUnavailable(logWikiServerFailure({
          event: 'wiki_dataset_unavailable',
          operation: 'handle_next_request',
          method: request.method,
          path: new URL(request.url).pathname,
        }, error));
      }
      return wikiDatasetUnavailableResponse(request, catalogRequestUnavailability()?.failureId);
    }
    const unavailable = catalogRequestUnavailability();
    if (unavailable === null || response.status < 500) return response;
    await response.body?.cancel().catch(() => undefined);
    return wikiDatasetUnavailableResponse(request, unavailable.failureId);
  });
}
