import 'server-only';

import { NonRetryableError } from 'cloudflare:workflows';
import { ThinkWorkflow, type ThinkWorkflowStep } from '@cloudflare/think/workflows';
import type { AgentWorkflowEvent } from 'agents/workflows';
import { markWorkflowStep, runInvocation } from '@daoyuan/monitoring/invocation';

import { promptWithDeadline, type AgentPromptSubmissions } from '@daoyuan/agent-runtime/prompt-deadline';
import {
  runWikiGenerationLane,
  WikiGenerationInputError,
  wikiGenerationWorkflowInputCodec,
  type WikiGenerationLaneResult,
  type WikiGenerationStep,
} from '@daoyuan/wiki-authoring/agent/generation';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { registerWorkshopObservability } from '@/platform/providers/cloudflare/observability-server';

import { countWikiGenerationEntries, logWikiGenerationLaneInterruption } from '../wiki-generation-lane-record';
import { createWorkshopWikiGenerationLaneRuntime } from '../wiki-generation-runtime';
import type { WorkshopWikiSummaryAgent } from '../wiki-summary-agent';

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
 * What a lane wrote and spent, as one line an operator reads the measurements
 * from. A lane that ended without running, or left entries unwritten, is also
 * a warning: the run did not fail, and a rerun writes what is missing.
 */
function logLaneResult(result: WikiGenerationLaneResult, executionId: string): void {
  const { counts, failedByReason } = countWikiGenerationEntries(result.status === 'completed' ? result.entries : []);
  const unwritten = (counts.failed ?? 0) + (counts.refused ?? 0);
  if (result.status !== 'completed' || unwritten > 0) {
    reportWorkshopFailure(new Error('A Wiki generation lane left entries unwritten'), {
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
 * passes. The SDK wraps only a `run` this class declares itself, so it is not
 * Sentry-instrumented; failures reach Cloudflare observability through the
 * Workshop reporter.
 */
export class WorkshopWikiGenerationWorkflow extends ThinkWorkflow<WorkshopWikiSummaryAgent> {
  override async run(event: AgentWorkflowEvent<unknown>, step: ThinkWorkflowStep) {
    registerWorkshopObservability();
    // Each replay of the run is an invocation of its own, which a runtime termination may end.
    return runInvocation(
      { trigger: 'workflow', operation: 'run_wiki_generation_workflow', executionId: event.instanceId },
      () => this.runLane(event, step),
      { announce: true },
    );
  }

  private async runLane(event: AgentWorkflowEvent<unknown>, step: ThinkWorkflowStep) {
    try {
      const result = await runWikiGenerationLane(
        event.payload,
        generationStep(step, this.agent, event.instanceId),
        {
          ...createWorkshopWikiGenerationLaneRuntime(this.env, this.agent, event.instanceId),
          observeInterruption: (interruption) => logWikiGenerationLaneInterruption(interruption, event.instanceId),
        },
      );
      logLaneResult(result, event.instanceId);
      return result;
    } catch (error) {
      const input = wikiGenerationWorkflowInputCodec.safeDecode(event.payload);
      reportWorkshopFailure(error, {
        boundary: 'workflow',
        subsystem: 'publication',
        operation: 'run_wiki_generation_workflow',
        executionId: event.instanceId,
        ...(input.success ? { actionId: input.data.data.runId } : {}),
      });
      // An input this version cannot read stays unreadable.
      throw error instanceof WikiGenerationInputError
        ? Object.assign(new NonRetryableError(error.message), { cause: error })
        : error;
    }
  }
}
