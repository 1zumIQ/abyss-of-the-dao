import 'server-only';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { DEFAULT_LOCALE } from '@daoyuan/i18n/core';
import { localizedPathname, pathnameLocale } from '@daoyuan/i18n/routing';
import { acceptsAgentMarkdown } from '@daoyuan/publishing/negotiation';
import { MARKDOWN_ROOT_PATH } from '@daoyuan/publishing/paths';
import * as Effect from 'effect/Effect';

import { isAgentFriendlyEnabled } from '#publishing/agent-friendly';
import { markdownPathOfPage } from '@/platform/publishing/markdown-pages';

type Dispatch = (request: Request) => Response | Promise<Response>;

/** Markdown documents and the reading guide, as published or in their builtin-only variant. */
const DOCUMENT_PATH = /^(?:\/api\/internal\/builtin)?\/(?:md(?:\/.*)?|sitemap\.md|llms\.txt)$/u;

/**
 * Reads a document from its route handler. vinext stores a handler's GET
 * alone and renders a HEAD each time without its validator, so a HEAD reads
 * the stored GET and drops its body: both methods then answer with the same
 * headers and the same 304.
 */
const readDocument = Effect.fn('wiki.markdown.read-document')(function* (request: Request, dispatch: Dispatch): Effect.fn.Return<Response, unknown> {
  if (request.method !== 'HEAD') return yield* portStep(() => dispatch(request));
  const response = yield* portStep(() => dispatch(new Request(request, { method: 'GET' })));
  // Reading to the end lets a cold document be stored.
  yield* portStep(() => response.arrayBuffer());
  return new Response(null, response);
});

/** A document's redirect to its canonical address, as the page's own redirect in the locale it was asked in. */
function pageRedirect(location: string, requested: URL): string {
  const target = new URL(location, requested);
  if (!target.pathname.startsWith(`${MARKDOWN_ROOT_PATH}/`)) return location;
  const page = target.pathname.slice(MARKDOWN_ROOT_PATH.length);
  return `${localizedPathname(page, pathnameLocale(requested.pathname) ?? DEFAULT_LOCALE)}${target.search}`;
}

/** Names a page's document and the reading guide beside the links the page already carries. */
function withDocumentLinks(page: Response, documentPath: string): Response {
  if (!page.ok || !page.headers.get('Content-Type')?.startsWith('text/html')) return page;
  const response = new Response(page.body, page);
  response.headers.append('Link', `<${documentPath}>; rel="alternate"; type="text/markdown"`);
  response.headers.append('Link', '</llms.txt>; rel="help"; type="text/plain"');
  return response;
}

/**
 * Selects a page's Markdown representation before vinext matches a route, so
 * a document and its HTML page keep separate stored responses. A negotiated
 * read and a direct `/md` read share one stored document.
 */
export function serveMarkdownRepresentation(request: Request, dispatch: Dispatch): Promise<Response> {
  return runPromise(Effect.gen(function* () {
    const requested = new URL(request.url);
    const reads = request.method === 'GET' || request.method === 'HEAD';
    if (reads && DOCUMENT_PATH.test(requested.pathname)) return yield* readDocument(request, dispatch);

    const documentPath = markdownPathOfPage(requested.pathname);
    if (
      !reads
      || documentPath === null
      || request.headers.get('RSC') === '1'
      || !isAgentFriendlyEnabled(process.env)
    ) return yield* portStep(() => dispatch(request));
    if (!acceptsAgentMarkdown(request.headers.get('Accept'))) {
      return withDocumentLinks(yield* portStep(() => dispatch(request)), documentPath);
    }

    const destination = new URL(documentPath, requested);
    destination.search = requested.search;
    const document = yield* readDocument(new Request(destination, request), dispatch);
    const response = new Response(document.body, document);
    response.headers.append('Vary', 'Accept');
    const location = response.headers.get('Location');
    if (location !== null) response.headers.set('Location', pageRedirect(location, requested));
    return response;
  }));
}
