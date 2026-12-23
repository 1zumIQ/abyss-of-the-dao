import 'server-only';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { readFailureKind } from '@daoyuan/effect-kit/failure-run';
import { createRepeatedFailures } from '@daoyuan/monitoring/repeated-failures';
import { logWikiServerFailure } from '@daoyuan/wiki-observability/server';
import * as Effect from 'effect/Effect';

import { withholdFromResponseCache } from '@/platform/catalog/response-cache';

/** The page content an Applause ranking read fills. */
type OptionalApplauseContent = 'featured_top' | 'rankings_board';

const recordOnce = createRepeatedFailures<string>();

/**
 * Renders a page without the Applause content whose read failed, and keeps
 * that reduced page out of the response cache. An unavailable store (an outage,
 * or a prerender without its configuration) is a warning; a bug is an error.
 * Every render repeats the failure, so an isolate records it once per window.
 */
export function orReducedView<A>(content: OptionalApplauseContent, reduced: () => A) {
  return (read: Effect.Effect<A, unknown>): Effect.Effect<A> => failWithRecordedDefects(read).pipe(
    Effect.catch((error) => Effect.sync(() => {
      const level = readFailureKind(error) === 'defect' ? 'error' : 'warning';
      recordOnce(`${content}:${level}`, (suppressedRecords) => logWikiServerFailure({
        event: 'wiki_applause_content_unavailable',
        operation: content,
        stage: 'ranking_read',
        suppressedRecords,
      }, error, level));
      withholdFromResponseCache();
      return reduced();
    })),
  );
}
