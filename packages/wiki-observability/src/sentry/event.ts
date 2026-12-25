import type { ErrorEvent, EventHint } from '@sentry/core';
import { daoyuanFailureTags } from '@daoyuan/monitoring/failure-reference';
import { isFailureRecorded } from '@daoyuan/monitoring/recorded-failures';
import { redactSentryEventUrlQueries, sentryRuntimeFailureKind } from '@daoyuan/monitoring/sentry-event';

function contextField(context: unknown, key: string): unknown {
  return typeof context === 'object' && context !== null ? (context as Record<string, unknown>)[key] : undefined;
}

/**
 * Wiki and Workshop share the Sentry project; `daoyuan.app` separates their
 * events and the shared `daoyuan.*` tags repeat the Wiki record's identity, so
 * one search finds a failure ID whichever app produced it. An event the SDK
 * captured itself for an error that already has a record is dropped.
 */
export function sanitizeWikiSentryEvent(event: ErrorEvent, hint: EventHint): ErrorEvent | null {
  if (event.contexts?.wiki === undefined && isFailureRecorded(hint.originalException)) return null;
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
        stage: contextField(wiki, 'stage') ?? contextField(wiki, 'phase'),
        reason: contextField(wiki, 'reason'),
        outcome: contextField(wiki, 'outcome'),
        // Server records name the Ray ID `rayId`; browser records, `requestId`.
        requestId: contextField(wiki, 'rayId') ?? contextField(wiki, 'requestId'),
        workItemId: contextField(wiki, 'workItemId'),
        executionId: contextField(wiki, 'executionId'),
        attempt: contextField(wiki, 'attempt'),
        terminal: contextField(wiki, 'terminal'),
        component: contextField(contextField(wiki, 'fault'), 'component'),
        route: contextField(wiki, 'routePath'),
        renderDigest: contextField(wiki, 'renderDigest'),
      }),
      'daoyuan.app': 'wiki',
    },
  };
}
