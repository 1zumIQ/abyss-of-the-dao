import 'server-only';

import { env } from 'cloudflare:workers';
import { getAgentByName } from 'agents';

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

export async function readWorkshopWorkflowStatus(
  kind: WorkshopWorkflowExecution['kind'],
  id: string,
  bindings: WorkshopWorkflowBindings,
) {
  const instance = await workflowBinding(kind, bindings).get(id);
  return (await instance.status()).status;
}

/** The caller has read a current, pending business execution. */
export async function startWorkshopWorkflow(
  work: WorkshopWorkflowStart,
  bindings: WorkshopWorkflowBindings = env,
): Promise<void> {
  const id = workshopWorkflowInstanceId(work);
  const params = work.kind === 'script_review' ? undefined
    : work.kind === 'validation'
      ? validationExecutionWorkflowInputCodec.encode({ validationRunId: work.validationRunId })
      : publicationWorkflowInputCodec.encode({
        releasePublicationId: work.releasePublicationId,
        attemptId: work.attemptId,
      });
  try {
    if (work.kind === 'script_review') {
      const agent = await getAgentByName(bindings.WORKSHOP_SCRIPT_REVIEW_AGENT, work.attemptId);
      await agent.startAnalysis();
    } else {
      await workflowBinding(work.kind, bindings).create({ id, params });
    }
  } catch (error) {
    // A lost response and an ID collision both resolve to the original
    // instance. Its state, including terminal state, belongs to Workflows.
    const status = await readWorkshopWorkflowStatus(work.kind, id, bindings).catch(() => 'unknown');
    if (status === 'unknown') throw error;
  }
}
