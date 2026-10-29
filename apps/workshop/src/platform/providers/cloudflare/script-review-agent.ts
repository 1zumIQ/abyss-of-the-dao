import 'server-only';

import { Think } from '@cloudflare/think';

import { scriptReviewWorkflowInputCodec } from '@daoyuan/script-review/domain/attempt';
import {
  SCRIPT_REVIEW_DERIVED_VIEW_ROOT,
  scriptReviewDerivedViewPath,
} from '@daoyuan/script-review/workflow/sandbox';
import type { ScriptReviewDerivedView } from '@daoyuan/script-review/workflow/stages';

// Named explicitly: the SDK otherwise derives the Agent binding from the
// class name, which bundling need not preserve.
const SCRIPT_REVIEW_AGENT_BINDING = 'WORKSHOP_SCRIPT_REVIEW_AGENT';
const SCRIPT_REVIEW_WORKFLOW_BINDING = 'WORKSHOP_SCRIPT_REVIEW_WORKFLOW';

function isMissingFile(error: unknown): boolean {
  return error instanceof Error && (error as Error & { code?: unknown }).code === 'ENOENT';
}

/**
 * One Agent per analysis attempt, addressed by the attempt ID. It starts the
 * attempt's analysis Workflow with the Agent context `ThinkWorkflow` needs;
 * the Workflow, not the Agent, runs the stages and settles the attempt. Its
 * workspace holds the attempt's review material, starting with the derived
 * views deobfuscation stores. The Agent's model and tools arrive with its
 * review stage.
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

  async clearDerivedViews(): Promise<void> {
    await this.workspace.fs.rm(SCRIPT_REVIEW_DERIVED_VIEW_ROOT, { recursive: true, force: true });
  }

  async writeDerivedView(view: ScriptReviewDerivedView, code: string): Promise<void> {
    const path = scriptReviewDerivedViewPath(view);
    await this.workspace.fs.mkdir(path.slice(0, path.lastIndexOf('/')), { recursive: true });
    await this.workspace.fs.writeFile(path, code);
  }

  async readDerivedView(view: ScriptReviewDerivedView): Promise<string | null> {
    try {
      return await this.workspace.fs.readFile(scriptReviewDerivedViewPath(view), 'utf8');
    } catch (error) {
      if (isMissingFile(error)) return null;
      throw error;
    }
  }
}
