import 'server-only';

import { wikiDatasetKeyResource, WikiDatasetUnavailableError } from '@daoyuan/data/dataset-reader';
import { defineMessages, translate, type Locale } from '@daoyuan/i18n/core';
import { requestLocale } from '@daoyuan/i18n/routing';
import { FAILURE_ID_HEADER, readRayIdHeader } from '@daoyuan/monitoring/failure-reference';
import {
  logWikiServerFailure,
} from '@daoyuan/wiki-observability/server';
import * as Effect from 'effect/Effect';
import * as Result from 'effect/Result';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  catalogRequestUnavailability,
  markCatalogRequestUnavailable,
  runWithCatalogRequestScope,
  type CatalogRequestUnavailability,
} from './request-scope';

/**
 * Unusable published bytes answer an uncached, retryable 503: never an empty
 * page, a 404 or a stored response. See "Catalog pointer and page refresh" in
 * docs/architecture/wiki-datasets-and-workshop-publishing.md.
 *
 * KV propagation of the referenced bytes is eventual, so the answer is
 * retried after KV's default cache period for a read.
 */
const WIKI_DATASET_RETRY_AFTER_SECONDS = 60;

const UNAVAILABLE_ERROR_NAME = 'WikiDatasetUnavailableError';
const MAX_CAUSE_DEPTH = 8;

/**
 * The reader's retryable error in an error or its `cause` chain, as the key
 * it could not use; null for any other error. An error that crossed a
 * serialization boundary keeps its name and may have lost its key.
 */
export function wikiDatasetUnavailability(error: unknown): Readonly<{ key?: string }> | null {
  const seen = new Set<unknown>();
  let current = error;
  for (let depth = 0; depth < MAX_CAUSE_DEPTH; depth += 1) {
    if (typeof current !== 'object' || current === null || seen.has(current)) return null;
    const { name, key, cause } = current as { name?: unknown; key?: unknown; cause?: unknown };
    if (current instanceof WikiDatasetUnavailableError || name === UNAVAILABLE_ERROR_NAME) {
      return typeof key === 'string' ? { key } : {};
    }
    seen.add(current);
    current = cause;
  }
  return null;
}

/** Whether an error, or an error in its `cause` chain, is the reader's retryable error. */
export function isWikiDatasetUnavailableError(error: unknown): boolean {
  return wikiDatasetUnavailability(error) !== null;
}

const messages = defineMessages({
  en: {
    title: 'Temporarily unavailable',
    body: 'The WIKI is updating. Try again in a minute.',
  },
  zh: {
    title: '暂时无法访问',
    body: '道渊 WIKI 正在更新，请一分钟后重试。',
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
  if (failureId !== undefined) headers.set(FAILURE_ID_HEADER, failureId);
  if (!isDocumentRequest(request)) return new Response(null, { status: 503, headers });

  const locale = requestLocale(request);
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Content-Language', locale);
  return new Response(request.method === 'HEAD' ? null : unavailablePage(locale), { status: 503, headers });
}

/** The kind of value the 503 records: an error that lost its key names none. */
function publishedResourceOf(key: string | undefined): string {
  return (key === undefined ? null : wikiDatasetKeyResource(key)) ?? 'unknown';
}

/**
 * Answers the 503 and writes its `wiki_dataset_unavailable` record. Every
 * such response is built here, so these records count the 503s: their rate
 * over the Worker's requests is the signal, and `resource` tells a namespace
 * without a published catalog (the pointer) from one missing value.
 * `elapsedMs` is how long the reader took to give up, the time a visitor
 * waited for the retryable answer. The failure itself was reported where it
 * was caught, under the same failure ID.
 */
function answerUnavailable(
  request: Request,
  unavailable: CatalogRequestUnavailability,
  startedAt: number,
  now: () => number,
): Response {
  logWikiServerFailure({
    event: 'wiki_dataset_unavailable',
    ...(unavailable.failureId === undefined ? {} : { failureId: unavailable.failureId }),
    method: request.method,
    path: new URL(request.url).pathname,
    resource: publishedResourceOf(unavailable.key),
    ...(unavailable.key === undefined ? {} : { key: unavailable.key }),
    elapsedMs: now() - startedAt,
    rayId: readRayIdHeader(request.headers) ?? undefined,
  }, undefined, 'warning');
  return wikiDatasetUnavailableResponse(request, unavailable.failureId);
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
  /** The wall clock the 503's `elapsedMs` is measured on; tests pass their own. */
  now: () => number = Date.now,
): Promise<Response> {
  const startedAt = now();
  return runWithCatalogRequestScope(() => runPromise(Effect.gen(function* () {
    const handled = yield* Effect.result(portStep(() => handle()));
    if (Result.isFailure(handled)) {
      const error = handled.failure;
      const escaped = wikiDatasetUnavailability(error);
      if (escaped === null) return yield* Effect.fail(error);
      if (catalogRequestUnavailability() === null) {
        markCatalogRequestUnavailable({
          failureId: logWikiServerFailure({
            event: 'wiki_request_failure',
            operation: 'handle_next_request',
            method: request.method,
            path: new URL(request.url).pathname,
            rayId: readRayIdHeader(request.headers) ?? undefined,
          }, error),
          ...escaped,
        });
      }
      return answerUnavailable(request, { ...escaped, ...catalogRequestUnavailability() }, startedAt, now);
    }
    const response = handled.success;
    const unavailable = catalogRequestUnavailability();
    if (unavailable === null || response.status < 500) return response;
    // The failed render body is replaced by the unavailable answer, whose
    // failure is already logged; a body that refuses to cancel is cleanup only.
    yield* portStep(() => response.body?.cancel()).pipe(Effect.ignore);
    return answerUnavailable(request, unavailable, startedAt, now);
  })));
}
