import 'server-only';

import { ThinkWorkflow, type ThinkWorkflowStep } from '@cloudflare/think/workflows';
import type { AgentWorkflowEvent } from 'agents/workflows';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { markWorkflowStep } from '@daoyuan/monitoring/invocation';

import { promptWithDeadline, type AgentPromptSubmissions } from '@daoyuan/agent-runtime/prompt-deadline';
import {
  runWikiGenerationLane,
  WikiGenerationInputError,
  wikiGenerationWorkflowInputCodec,
  type WikiGenerationLaneResult,
  type WikiGenerationStep,
} from '@daoyuan/wiki-authoring/agent/generation';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { workshopWorkflow } from '@/platform/providers/cloudflare/observed-entry';

import { countWikiGenerationEntries, logWikiGenerationLaneInterruption } from '../wiki-generation-lane-record';
import { createWorkshopWikiGenerationLaneRuntime } from '../wiki-generation-runtime';
import type { WorkshopWikiSummaryAgent } from '../wiki-summary-agent';
import { nonRetryableFailure } from './workflow-rejection';

/**
 * Lane step results are plain data, so the core's step drops only the SDK's
 * compile-time serializability constraint. The runtime's step is an RPC stub,
 * whose methods can only be called, never bound. The Agent's submission is
 * cancelled only once the group's deadline has passed.
 */
function generationStep(
  step: ThinkWorkflowStep,
  agent: AgentPromptSubmissions,
  workflowRunId: string,
): WikiGenerationStep {
  // Each step callback is an invocation of its own, whose start record names the step and run.
  const stepDo = (name: string, policy: Parameters<WikiGenerationStep['do']>[1], callback: () => Promise<never>) => (
    step.do(name, policy, markWorkflowStep({ operation: name, executionId: workflowRunId }, callback))
  );
  return Object.freeze({
    do: stepDo as WikiGenerationStep['do'],
    sleep: (name, duration) => step.sleep(name, duration),
    prompt: (name, options) => promptWithDeadline(step, agent, name, options),
  });
}

/**
 * A lane that ended without running, or left entries unwritten: `reason` is
 * `entries_unwritten` or the lane's own reason for not running.
 */
class WikiGenerationLaneIncomplete extends Data.TaggedError('WikiGenerationLaneIncomplete')<{
  readonly reason: string;
  readonly runId: string;
}> {}

/**
 * What a lane wrote and spent, as one line an operator reads the measurements
 * from. A lane that ended without running, or left entries unwritten, is also
 * a warning: the run did not fail, and a rerun writes what is missing.
 */
function logLaneResult(result: WikiGenerationLaneResult, executionId: string): void {
  const { counts, failedByReason } = countWikiGenerationEntries(result.status === 'completed' ? result.entries : []);
  const unwritten = (counts.failed ?? 0) + (counts.refused ?? 0);
  if (result.status !== 'completed' || unwritten > 0) {
    const incomplete = new WikiGenerationLaneIncomplete({
      reason: result.status === 'completed' ? 'entries_unwritten' : result.reason,
      runId: result.runId,
    });
    reportWorkshopFailure(incomplete, {
      level: 'warning',
      boundary: 'workflow',
      subsystem: 'publication',
      operation: 'observe_wiki_generation_lane',
      executionId,
      actionId: result.runId,
      retryable: false,
      errorProjection: result.status === 'completed'
        ? {
          kind: 'WikiGenerationEntriesUnwritten',
          counters: counts,
          ...(counts.failed ? { cause: { kind: 'WikiGenerationEntryFailures', counters: failedByReason } } : {}),
        }
        : { kind: 'WikiGenerationLaneUnavailable', reason: result.reason, counters: { refreshed: result.refreshed } },
    });
  }
  console.info(JSON.stringify({
    event: 'wiki.generation_lane',
    executionId,
    runId: result.runId,
    lane: result.lane,
    packageId: result.packageId,
    version: result.version,
    status: result.status,
    ...(result.status === 'completed'
      ? {
        model: result.model,
        sdkRevision: result.sdkRevision,
        entries: result.entries.length,
        counts,
        failedByReason,
        usage: result.usage,
        wallMs: result.finishedAt - result.startedAt,
      }
      : { reason: result.reason, refreshed: result.refreshed }),
  }));
}

/**
 * One lane of a Wiki generation run, started only by the lane's Agent. The
 * Wiki authoring core sequences its groups, gates each answer and selects what
 * passes.
 */
/** The run itself; tests drive it with the step the Agents SDK would extend. */
export class WorkshopWikiGenerationWorkflowBase extends ThinkWorkflow<WorkshopWikiSummaryAgent> {
  override run(event: AgentWorkflowEvent<unknown>, step: ThinkWorkflowStep) {
    return this.runLane(event, step);
  }

  private runLane(event: AgentWorkflowEvent<unknown>, step: ThinkWorkflowStep) {
    return runPromise(portStep(() => runWikiGenerationLane(
      event.payload,
      generationStep(step, this.agent, event.instanceId),
      {
        ...createWorkshopWikiGenerationLaneRuntime(this.env, this.agent, event.instanceId),
        observeInterruption: (interruption) => logWikiGenerationLaneInterruption(interruption, event.instanceId),
      },
    )).pipe(
      Effect.tap((result) => Effect.sync(() => { logLaneResult(result, event.instanceId); })),
      // A thrown failure is reported and rethrown like a rejected one.
      Effect.catchDefect(Effect.fail),
      Effect.mapError((error) => {
        const input = wikiGenerationWorkflowInputCodec.safeDecode(event.payload);
        reportWorkshopFailure(error, {
          boundary: 'workflow',
          subsystem: 'publication',
          operation: 'run_wiki_generation_workflow',
          executionId: event.instanceId,
          terminal: true,
          ...(input.success ? { actionId: input.data.data.runId, workItemId: input.data.data.runId } : {}),
        });
        // An input this version cannot read stays unreadable.
        return error instanceof WikiGenerationInputError
          ? nonRetryableFailure(error)
          : error;
      }),
    ));
  }
}

/**
 * Each replay of the run is an announced invocation of its own. The Agents SDK
 * wraps only a `run` the exported class declares itself, which the observed
 * class does, so the run is Sentry-instrumented too.
 */
export const WorkshopWikiGenerationWorkflow = workshopWorkflow(WorkshopWikiGenerationWorkflowBase, {
  operation: 'run_wiki_generation_workflow',
  subsystem: 'publication',
  identify: (event) => {
    const input = wikiGenerationWorkflowInputCodec.safeDecode(event.payload);
    return input.success ? { workItemId: input.data.data.runId } : {};
  },
});
export type WorkshopWikiGenerationWorkflow = WorkshopWikiGenerationWorkflowBase;
