import { getCdnCacheAdapter } from 'vinext/shims/cdn-cache';
import {
  consumeDynamicUsage, getAndClearPendingCookies, getDraftModeCookieHeader,
  headersContextFromRequest, markDynamicUsage, runWithHeadersContext, setHeadersAccessPhase,
} from 'vinext/shims/headers';
import { runWithExecutionContext } from 'vinext/shims/request-context';
import { applyAppMiddleware } from '../../node_modules/vinext/dist/server/app-middleware.js';
import { executeAppRouteHandler } from '../../node_modules/vinext/dist/server/app-route-handler-execution.js';
import { createWorkerCacheabilityAdmissionContext, finalizeWorkerCacheabilityResponse } from '../../node_modules/vinext/dist/server/cacheability-request.js';
import { beginRouteCacheability } from '../../node_modules/vinext/dist/shims/cacheability-classification.js';

type Middleware = Parameters<typeof applyAppMiddleware>[0]['module'];

/** Test the installed framework's final response, with the actual app matcher
 * and handler supplied by colocated tests. No app implementation is imported here. */
export async function runCdnRoute(request: Request, options: Readonly<{
  middleware: Middleware;
  handler: (request: Request) => Promise<Response>;
  dynamic: string;
  context?: Parameters<typeof createWorkerCacheabilityAdmissionContext>[0];
  onError?: (error: Error) => void;
}>): Promise<Response> {
  const pathname = new URL(request.url).pathname;
  const adapter = getCdnCacheAdapter();
  const context = createWorkerCacheabilityAdmissionContext(
    options.context ?? { waitUntil() {} }, request, undefined, undefined,
    adapter.requiresCompletedResponseAdmission, adapter.responseVary,
    undefined, undefined, { applyCompletedResponsePolicy: true },
  );
  return runWithExecutionContext(context, () => runWithHeadersContext(headersContextFromRequest(request), async () => {
    const middlewareContext = { headers: null, requestHeaders: null, status: null };
    const middleware = await applyAppMiddleware({
      cleanPathname: pathname, context: middlewareContext, isProxy: true, request,
      module: options.middleware,
    });
    if (middleware.kind === 'response') return finalizeWorkerCacheabilityResponse(middleware.response, context);
    beginRouteCacheability('app-route', pathname);
    const response = await executeAppRouteHandler({
      request, handler: { dynamic: options.dynamic }, handlerFn: options.handler,
      method: request.method, params: null, routePattern: pathname, cleanPathname: pathname,
      isProduction: true, isAutoHead: false, isDraftMode: false, middlewareContext,
      executionContext: context, revalidateSeconds: null,
      consumeDynamicUsage, markDynamicUsage, getAndClearPendingCookies, getDraftModeCookieHeader,
      setHeadersAccessPhase, clearRequestContext() {}, getCollectedFetchTags: () => [],
      buildPageCacheTags: () => [], isrRouteKey: (path) => path,
      isrSet: async () => { throw new Error('Explicit CDN responses must not create a second ISR store'); },
      reportRequestError: (error) => {
        if (!options.onError || !(error instanceof Error)) throw error;
        options.onError(error);
      },
    });
    return finalizeWorkerCacheabilityResponse(response, context);
  }));
}
