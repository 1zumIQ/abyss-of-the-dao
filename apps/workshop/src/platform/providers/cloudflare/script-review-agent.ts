import 'server-only';

import { Think } from '@cloudflare/think';

import { scriptReviewWorkflowInputCodec } from '@daoyuan/script-review/domain/attempt';

// Named explicitly: the SDK otherwise derives the Agent binding from the
// class name, which bundling need not preserve.
const SCRIPT_REVIEW_AGENT_BINDING = 'WORKSHOP_SCRIPT_REVIEW_AGENT';
const SCRIPT_REVIEW_WORKFLOW_BINDING = 'WORKSHOP_SCRIPT_REVIEW_WORKFLOW';

/**
 * One Agent per analysis attempt, addressed by the attempt ID. It starts the
 * attempt's analysis Workflow with the Agent context `ThinkWorkflow` needs;
 * the Workflow, not the Agent, runs the stages and settles the attempt. The
 * Agent's model and tools arrive with its review stage.
 */
export class WorkshopScriptReviewAgent extends Think<CloudflareEnv> {
  async startAnalysis(attemptId: string, workflowRunId: string): Promise<string> {
    try {
      return await this.runWorkflow(
        SCRIPT_REVIEW_WORKFLOW_BINDING,
        scriptReviewWorkflowInputCodec.encode({ attemptId }),
        { id: workflowRunId, agentBinding: SCRIPT_REVIEW_AGENT_BINDING, metadata: { attemptId } },
      );
    } catch (error) {
      // A redelivered dispatch finds the run that an earlier start created.
      if (this.getWorkflow(workflowRunId) !== undefined) return workflowRunId;
      throw error;
    }
  }
}
