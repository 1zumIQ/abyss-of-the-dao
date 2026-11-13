import 'server-only';

import { markCatalogRequestUnavailable } from './request-scope';
import { withholdFromResponseCache } from './response-cache';
import { wikiDatasetUnavailability } from './unavailable';

/**
 * The request-error hook's part of the 503: a render or route handler that
 * failed on unusable published bytes marks its request, which the Worker
 * entry answers with the retryable 503 when the response failed, and keeps
 * the render out of the response cache, which also covers a 200 whose shell
 * was already streamed. Returns whether the error was such a failure.
 */
export function recordWikiDatasetRequestError(error: unknown, failureId: string | undefined): boolean {
  const unavailability = wikiDatasetUnavailability(error);
  if (unavailability === null) return false;
  markCatalogRequestUnavailable({ ...(failureId === undefined ? {} : { failureId }), ...unavailability });
  withholdFromResponseCache();
  return true;
}
