import 'server-only';

import { env } from 'cloudflare:workers';
import { getAgentByName } from 'agents';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { publicationWorkflowInputCodec } from '@daoyuan/publication/domain';
import { publicationWorkflowRunId } from '@daoyuan/publication/domain/attempt';
import { validationExecutionWorkflowInputCodec } from '@daoyuan/validation/domain';

import { scriptReviewWorkflowRunId } from '@daoyuan/script-review/domain/attempt';

import { cloudflareWorkflowInstanceId, wikiGenerationLaneInstanceId } from './workflow-instance-id';

type WorkshopWorkflowStart =
  | Readonly<{ kind: 'validation'; validationRunId: string }>
  | Readonly<{ kind: 'publication'; releasePublicationId: string; attemptId: string }>
  | Readonly<{ kind: 'script_review'; attemptId: string }>;

export type WorkshopWorkflowExecution = WorkshopWorkflowStart
  | Readonly<{ kind: 'wiki_generation'; runId: string; lane: number }>;

export type WorkshopWorkflowBindings = Pick<typeof env,
  | 'WORKSHOP_VALIDATION_WORKFLOW'
  | 'WORKSHOP_PUBLICATION_WORKFLOW'
  | 'WORKSHOP_SCRIPT_REVIEW_WORKFLOW'
  | 'WORKSHOP_SCRIPT_REVIEW_AGENT'
  | 'WORKSHOP_WIKI_GENERATION_WORKFLOW'
>;

function workflowBinding(kind: WorkshopWorkflowExecution['kind'], bindings: WorkshopWorkflowBindings): Workflow {
  switch (kind) {
    case 'validation': return bindings.WORKSHOP_VALIDATION_WORKFLOW;
    case 'publication': return bindings.WORKSHOP_PUBLICATION_WORKFLOW;
    case 'script_review': return bindings.WORKSHOP_SCRIPT_REVIEW_WORKFLOW;
    case 'wiki_generation': return bindings.WORKSHOP_WIKI_GENERATION_WORKFLOW;
  }
}

export function workshopWorkflowInstanceId(work: WorkshopWorkflowExecution): string {
  switch (work.kind) {
    case 'validation': return cloudflareWorkflowInstanceId('validation', work.validationRunId);
    case 'publication': return publicationWorkflowRunId(work.attemptId);
    case 'script_review': return scriptReviewWorkflowRunId(work.attemptId);
    case 'wiki_generation': return wikiGenerationLaneInstanceId(work);
  }
}

const readWorkflowStatus = Effect.fn('workshop.workflow.read-status')(function* (
  kind: WorkshopWorkflowExecution['kind'],
  id: string,
  bindings: WorkshopWorkflowBindings,
) {
  const instance = yield* portStep(() => workflowBinding(kind, bindings).get(id));
  return (yield* portStep(() => instance.status())).status;
});

type WorkflowStatus = Effect.Success<ReturnType<typeof readWorkflowStatus>>;

export function readWorkshopWorkflowStatus(
  kind: WorkshopWorkflowExecution['kind'],
  id: string,
  bindings: WorkshopWorkflowBindings,
): Promise<WorkflowStatus> {
  return runPromise(readWorkflowStatus(kind, id, bindings));
}

/** Which statuses end a run. A status Cloudflare adds does not compile until it is decided here. */
const TERMINAL_WORKFLOW_STATUSES: Readonly<Record<WorkflowStatus, boolean>> = {
  queued: false,
  running: false,
  paused: false,
  waiting: false,
  waitingForPause: false,
  rollingBack: false,
  // The provider cannot say; only the owner decides what a missing run permits.
  unknown: false,
  complete: true,
  errored: true,
  terminated: true,
};

export function isTerminalWorkflowStatus(status: WorkflowStatus): boolean {
  return TERMINAL_WORKFLOW_STATUSES[status];
}

/** The caller has read a current, pending business execution. */
export function startWorkshopWorkflow(
  work: WorkshopWorkflowStart,
  bindings: WorkshopWorkflowBindings = env,
): Promise<void> {
  return runPromise(startWorkflow(work, bindings));
}

const startWorkflow = Effect.fn('workshop.workflow.start')(function* (
  work: WorkshopWorkflowStart,
  bindings: WorkshopWorkflowBindings,
) {
  const id = workshopWorkflowInstanceId(work);
  const params = work.kind === 'script_review' ? undefined
    : work.kind === 'validation'
      ? validationExecutionWorkflowInputCodec.encode({ validationRunId: work.validationRunId })
      : publicationWorkflowInputCodec.encode({
        releasePublicationId: work.releasePublicationId,
        attemptId: work.attemptId,
      });
  const start = work.kind === 'script_review'
    ? portStep(() => getAgentByName(bindings.WORKSHOP_SCRIPT_REVIEW_AGENT, work.attemptId)).pipe(
        Effect.andThen((agent) => portStep(() => agent.startAnalysis())),
      )
    : portStep(() => workflowBinding(work.kind, bindings).create({ id, params }));
  yield* start.pipe(Effect.catch((error) => readWorkflowStatus(work.kind, id, bindings).pipe(
    // A status that cannot be read leaves the start's own failure standing.
    Effect.orElseSucceed(() => 'unknown' as const),
    // A lost response and an ID collision both resolve to the original
    // instance. Its state, including terminal state, belongs to Workflows.
    Effect.flatMap((status) => (status === 'unknown' ? Effect.fail(error) : Effect.void)),
  )));
});
