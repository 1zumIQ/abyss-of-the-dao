import 'server-only';

import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from 'cloudflare:workers';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { failWithRecordedDefects } from '@daoyuan/effect-kit/failure';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { markWorkflowStep } from '@daoyuan/monitoring/invocation';

import {
  isRetryableWikiPublicationFailure,
  observeWikiPublicationRun,
  runWikiPublicationTask,
  wikiPublicationWorkflowInputCodec,
  type WikiPublicationRun,
  type WikiPublicationTask,
  type WikiPublicationWorkflowInput,
} from '@daoyuan/wiki-authoring/publication';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import { workshopWorkflow } from '@/platform/providers/cloudflare/observed-entry';
import { wikiPublishedDatasets } from '@/platform/providers/cloudflare/wiki-publication';
import { publishWorkshopWikiCatalog } from '@/platform/wiki/publication-source';

import { nonRetryableFailure, workflowRejection } from './workflow-rejection';

// KV limits one key to one write per second; a retry must outwait it.
const RETRIES = Object.freeze({
  limit: 5,
  backoff: 'exponential' as const,
  delay: 2_000,
});

/** Each task's step name, which running instances have recorded, and the operation its failures are reported under. */
const TASKS = Object.freeze({
  publish: { step: 'publish wiki catalog', operation: 'publish_wiki_catalog' },
  retain: { step: 'retain wiki datasets', operation: 'retain_wiki_datasets' },
  takedown: { step: 'take down wiki entry', operation: 'take_down_wiki_entry' },
} as const satisfies Record<WikiPublicationTask, Readonly<{ step: string; operation: string }>>);

/**
 * A finished run an operator should look at: `reason` is the observation's
 * kind, such as a lag past the Wiki's freshness bound.
 */
class WikiPublicationRunNeedsAttention extends Data.TaggedError('WikiPublicationRunNeedsAttention')<{
  readonly reason: string;
  readonly operation: string;
  readonly durationMs?: number;
}> {}

/**
 * The run's one line in Workers Logs, and a warning for a run an operator
 * should look at. See "Wiki publication signals" in
 * docs/operations/wiki-datasets.md.
 */
function recordRun(
  input: WikiPublicationWorkflowInput,
  run: WikiPublicationRun,
  event: Readonly<WorkflowEvent<unknown>>,
): void {
  const { record, warnings } = observeWikiPublicationRun(input, run, {
    executionId: event.instanceId,
    requestedAt: event.timestamp.getTime(),
    finishedAt: Date.now(),
  });
  console.info(JSON.stringify(record));
  for (const { operation, kind, durationMs } of warnings) {
    const attention = new WikiPublicationRunNeedsAttention({
      reason: kind,
      operation,
      ...(durationMs === undefined ? {} : { durationMs }),
    });
    reportWorkshopFailure(attention, {
      level: 'warning',
      boundary: 'workflow',
      subsystem: 'publication',
      operation,
      executionId: event.instanceId,
      retryable: false,
      errorProjection: { kind, ...(durationMs === undefined ? {} : { durationMs }) },
    });
  }
}

/**
 * Projects current selections into the Wiki Dataset namespace, removes
 * expired keys, or takes one entry's retained bytes down. Wrangler limits it
 * to one running instance, which makes it the sole writer of the catalog
 * pointer.
 *
 * Each task is one step: a waiting instance releases its slot, so a snapshot
 * read and a pointer write split across steps could publish an older state
 * over a newer one.
 */
class WikiPublicationWorkflowBase extends WorkflowEntrypoint<CloudflareEnv, unknown> {
  run(event: Readonly<WorkflowEvent<unknown>>, step: WorkflowStep) {
    const decoded = wikiPublicationWorkflowInputCodec.safeDecode(event.payload);
    const input = decoded.success ? decoded.data.data : undefined;
    return runPromise(Effect.gen({ self: this }, function* () {
      if (input === undefined) {
        return yield* Effect.fail(workflowRejection(
          'WikiPublicationWorkflowRejected',
          'input_invalid',
          'Wiki publication Workflow input is invalid',
          decoded.success ? undefined : decoded.error,
        ));
      }
      const published = wikiPublishedDatasets(this.env);
      if (published === null) {
        return yield* Effect.fail(workflowRejection(
          'WikiPublicationWorkflowRejected',
          'binding_missing',
          'The Wiki Dataset namespace or the Wiki catalog pointer is not bound',
        ));
      }
      const name = TASKS[input.task].step;
      const run = yield* portStep(() => step.do(name, { retries: RETRIES }, markWorkflowStep(
        { operation: name, executionId: event.instanceId },
        () => runPromise(portStep(() => runWikiPublicationTask(input, published, publishWorkshopWikiCatalog)).pipe(
          Effect.mapError((error) => (isRetryableWikiPublicationFailure(error)
            ? error
            : nonRetryableFailure(error))),
        )),
      )));
      recordRun(input, run, event);
      return run;
    }).pipe(
      // A thrown failure is reported and rethrown like a rejected one.
      failWithRecordedDefects,
      Effect.tapError((error) => Effect.sync(() => {
        reportWorkshopFailure(error, {
          boundary: 'workflow',
          subsystem: 'publication',
          operation: input === undefined ? 'run_wiki_publication_workflow' : TASKS[input.task].operation,
          executionId: event.instanceId,
          terminal: true,
        });
      })),
    ));
  }
}

/** Each replay of the run is an announced invocation of its own, which a runtime termination may end. */
export const WikiPublicationWorkflow = workshopWorkflow(WikiPublicationWorkflowBase, {
  operation: 'run_wiki_publication_workflow',
  subsystem: 'publication',
  operations: Object.fromEntries(Object.values(TASKS).map(({ step, operation }) => [step, operation])),
});
export type WikiPublicationWorkflow = WikiPublicationWorkflowBase;
