import type { ErrorEvent } from '@sentry/core';
import { daoyuanFailureTags } from '@daoyuan/monitoring/failure-reference';
import { redactSentryEventUrlQueries, sentryRuntimeFailureKind } from '@daoyuan/monitoring/sentry';

function contextField(context: unknown, key: string): unknown {
  return typeof context === 'object' && context !== null ? (context as Record<string, unknown>)[key] : undefined;
}

/**
 * Wiki and Workshop share the Sentry project; `daoyuan.app` separates their
 * events and the shared `daoyuan.*` tags repeat the Wiki record's identity, so
 * one search finds a failure ID whichever app produced it.
 */
export function sanitizeWikiSentryEvent(event: ErrorEvent): ErrorEvent {
  const runtimeFailure = sentryRuntimeFailureKind(event);
  const redacted = redactSentryEventUrlQueries(event);
  const tags = redacted.tags ?? {};
  // Tags are not redacted: read the correlation values from the redacted context.
  const wiki = redacted.contexts?.wiki;
  return {
    ...redacted,
    ...(runtimeFailure === undefined || event.fingerprint === undefined ? {} : {
      fingerprint: [...event.fingerprint, runtimeFailure],
    }),
    tags: {
      ...tags,
      ...daoyuanFailureTags({
        failureId: tags['wiki.failure_id'] ?? contextField(wiki, 'failureId'),
        operation: tags['wiki.operation'] ?? contextField(wiki, 'operation'),
        stage: tags['wiki.stage'] ?? contextField(wiki, 'phase'),
        reason: contextField(wiki, 'reason'),
        outcome: contextField(wiki, 'outcome'),
        // Server records name the Ray ID `rayId`; browser records keep a response's in their details.
        requestId: contextField(wiki, 'rayId') ?? contextField(contextField(wiki, 'details'), 'requestId'),
        renderDigest: contextField(wiki, 'renderDigest'),
      }),
      'daoyuan.app': 'wiki',
    },
  };
}
