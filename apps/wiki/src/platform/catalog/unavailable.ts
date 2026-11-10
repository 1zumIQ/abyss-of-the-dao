import 'server-only';

import { WikiDatasetUnavailableError } from '@daoyuan/data/dataset-reader';
import { logWikiServerFailure, WIKI_FAILURE_ID_HEADER } from '@daoyuan/wiki-observability/server';

/**
 * KV propagation is eventual, so unusable published bytes are retried after
 * about one pointer cache period.
 */
const WIKI_DATASET_RETRY_AFTER_SECONDS = 60;

/** The uncached, retryable answer to published bytes that cannot be used right now. */
function wikiDatasetUnavailableResponse(failureId?: string): Response {
  return new Response(null, {
    status: 503,
    headers: {
      'Cache-Control': 'no-store',
      'CDN-Cache-Control': 'no-store',
      'Retry-After': String(WIKI_DATASET_RETRY_AFTER_SECONDS),
      ...(failureId === undefined ? {} : { [WIKI_FAILURE_ID_HEADER]: failureId }),
    },
  });
}

/**
 * Runs a route handler that reads published Datasets and answers unusable
 * published bytes with an uncached, retryable 503. Other failures propagate.
 */
export async function respondToDatasetUnavailable(
  operation: string,
  handle: () => Promise<Response>,
): Promise<Response> {
  try {
    return await handle();
  } catch (error) {
    if (!(error instanceof WikiDatasetUnavailableError)) throw error;
    const failureId = logWikiServerFailure({
      event: 'wiki_dataset_unavailable',
      operation,
      key: error.key,
    }, error);
    return wikiDatasetUnavailableResponse(failureId);
  }
}
